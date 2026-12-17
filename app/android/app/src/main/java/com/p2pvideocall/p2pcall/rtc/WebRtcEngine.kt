package com.p2pvideocall.p2pcall.rtc

import android.content.Context
import android.util.Log
import com.p2pvideocall.p2pcall.core.Facing
import com.p2pvideocall.p2pcall.core.IceState
import com.p2pvideocall.p2pcall.core.RtcEngine
import com.p2pvideocall.p2pcall.core.RtcEngineListener
import org.webrtc.AudioSource
import org.webrtc.AudioTrack
import org.webrtc.Camera2Enumerator
import org.webrtc.CameraVideoCapturer
import org.webrtc.DefaultVideoDecoderFactory
import org.webrtc.DefaultVideoEncoderFactory
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.MediaStreamTrack
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.RtpReceiver
import org.webrtc.RtpTransceiver
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.SurfaceTextureHelper
import org.webrtc.VideoSource
import org.webrtc.VideoTrack
import org.webrtc.audio.JavaAudioDeviceModule

/**
 * The real engine: WebRTC peer connection, Camera2 capture and audio, all in native code.
 * ICE servers are EMPTY on purpose: only local "host" candidates are gathered, so no STUN or TURN server is needed and the
 * media goes straight from phone to phone on the same Wi-Fi or hotspot.
 *
 * All public methods are called from the scheduler thread. WebRTC callbacks arrive on WebRTC threads and are forwarded to
 * [listener] (CallLeg re-posts them to the scheduler).
 */
class WebRtcEngine(context: Context) : RtcEngine {
    private val appContext = context.applicationContext

    override var listener: RtcEngineListener? = null
    @Volatile override var facing: Facing = Facing.FRONT
        private set

    override val hasCamera: Boolean
        get() = try {
            Camera2Enumerator(appContext).deviceNames.isNotEmpty()
        } catch (_: Exception) {
            false
        }

    // everything below exists only between prepare() and release()
    private var factory: PeerConnectionFactory? = null
    private var audioDeviceModule: JavaAudioDeviceModule? = null
    private var peerConnection: PeerConnection? = null
    private var audioSource: AudioSource? = null
    private var audioTrack: AudioTrack? = null
    private var capturer: CameraVideoCapturer? = null
    private var textureHelper: SurfaceTextureHelper? = null
    private var videoSource: VideoSource? = null
    private var videoTrack: VideoTrack? = null
    private var remoteVideo: VideoTrack? = null

    private var capturing = false
    private var cameraWanted = false // the person's choice
    private var videoPaused = false  // app in background
    private var remoteDescriptionSet = false
    private val pendingIce = ArrayList<IceCandidate>()

    // ---- setup -------------------------------------------------------------------------------------------------

    override fun prepare(isOfferer: Boolean, wantVideo: Boolean, micOn: Boolean, cameraOn: Boolean): Boolean {
        release() // never keep anything from an earlier call
        return try {
            val egl = RtcRuntime.eglBase(appContext)
            val adm = JavaAudioDeviceModule.builder(appContext)
                .setUseHardwareAcousticEchoCanceler(true)
                .setUseHardwareNoiseSuppressor(true)
                .createAudioDeviceModule()
            audioDeviceModule = adm
            val f = PeerConnectionFactory.builder()
                .setAudioDeviceModule(adm)
                .setVideoEncoderFactory(DefaultVideoEncoderFactory(egl.eglBaseContext, true, true))
                .setVideoDecoderFactory(DefaultVideoDecoderFactory(egl.eglBaseContext))
                .createPeerConnectionFactory()
            factory = f

            val config = PeerConnection.RTCConfiguration(emptyList()).apply { // no STUN, no TURN
                sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
                continualGatheringPolicy = PeerConnection.ContinualGatheringPolicy.GATHER_CONTINUALLY
                iceTransportsType = PeerConnection.IceTransportsType.ALL
            }
            val pc = f.createPeerConnection(config, observer) ?: throw IllegalStateException("createPeerConnection returned null")
            peerConnection = pc
            RtcCounters.peerConnections.incrementAndGet()

            audioSource = f.createAudioSource(MediaConstraints()).also { RtcCounters.audioSources.incrementAndGet() }
            audioTrack = f.createAudioTrack("audio0", audioSource).also {
                it.setEnabled(micOn)
                RtcCounters.localAudioTracks.incrementAndGet()
                pc.addTrack(it, listOf(STREAM_ID))
            }

            if (wantVideo) {
                startVideo(f, egl, pc, cameraOn)
            } else {
                // audio-only for us, but we can still receive the other side's video
                pc.addTransceiver(
                    MediaStreamTrack.MediaType.MEDIA_TYPE_VIDEO,
                    RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.RECV_ONLY)
                )
            }
            true
        } catch (t: Throwable) {
            Log.e(TAG, "prepare failed", t)
            release()
            false
        }
    }

    private fun startVideo(f: PeerConnectionFactory, egl: org.webrtc.EglBase, pc: PeerConnection, cameraOn: Boolean) {
        val enumerator = Camera2Enumerator(appContext)
        val names = enumerator.deviceNames
        val name = names.firstOrNull { enumerator.isFrontFacing(it) } ?: names.firstOrNull()
            ?: throw IllegalStateException("no camera")
        facing = if (enumerator.isFrontFacing(name)) Facing.FRONT else Facing.BACK
        val cap = enumerator.createCapturer(name, cameraEvents) ?: throw IllegalStateException("could not open the camera")
        capturer = cap
        RtcCounters.videoCapturers.incrementAndGet()
        val helper = SurfaceTextureHelper.create("CaptureThread", egl.eglBaseContext)
        textureHelper = helper
        val source = f.createVideoSource(cap.isScreencast)
        videoSource = source
        RtcCounters.videoSources.incrementAndGet()
        cap.initialize(helper, appContext, source.capturerObserver)
        val track = f.createVideoTrack("video0", source)
        RtcCounters.localVideoTracks.incrementAndGet()
        track.setEnabled(cameraOn)
        videoTrack = track
        pc.addTrack(track, listOf(STREAM_ID))
        VideoSinks.setTrack(VideoKind.LOCAL, track)
        cameraWanted = cameraOn
        videoPaused = false
        applyCapture()
    }

    // ---- negotiation -------------------------------------------------------------------------------------------

    override fun createOffer(iceRestart: Boolean) {
        val pc = peerConnection ?: return
        val constraints = MediaConstraints().apply {
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveAudio", "true"))
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveVideo", "true"))
            if (iceRestart) mandatory.add(MediaConstraints.KeyValuePair("IceRestart", "true"))
        }
        pc.createOffer(object : SdpAdapter("createOffer") {
            override fun onCreateSuccess(desc: SessionDescription) {
                pc.setLocalDescription(object : SdpAdapter("setLocal(offer)") {
                    override fun onSetSuccess() {
                        listener?.onLocalDescription("offer", desc.description)
                    }
                }, desc)
            }
        }, constraints)
    }

    override fun applyRemoteOffer(sdp: String) {
        val pc = peerConnection ?: return
        pc.setRemoteDescription(object : SdpAdapter("setRemote(offer)") {
            override fun onSetSuccess() {
                remoteDescriptionSet = true
                flushPendingIce(pc)
                pc.createAnswer(object : SdpAdapter("createAnswer") {
                    override fun onCreateSuccess(desc: SessionDescription) {
                        pc.setLocalDescription(object : SdpAdapter("setLocal(answer)") {
                            override fun onSetSuccess() {
                                listener?.onLocalDescription("answer", desc.description)
                            }
                        }, desc)
                    }
                }, MediaConstraints())
            }
        }, SessionDescription(SessionDescription.Type.OFFER, sdp))
    }

    override fun applyRemoteAnswer(sdp: String) {
        val pc = peerConnection ?: return
        pc.setRemoteDescription(object : SdpAdapter("setRemote(answer)") {
            override fun onSetSuccess() {
                remoteDescriptionSet = true
                flushPendingIce(pc)
            }
        }, SessionDescription(SessionDescription.Type.ANSWER, sdp))
    }

    override fun addRemoteIceCandidate(sdpMid: String?, sdpMLineIndex: Int, candidate: String) {
        val pc = peerConnection ?: return
        val c = IceCandidate(sdpMid, sdpMLineIndex, candidate)
        if (remoteDescriptionSet) pc.addIceCandidate(c) else pendingIce.add(c) // a candidate may arrive before the offer is applied
    }

    private fun flushPendingIce(pc: PeerConnection) {
        pendingIce.forEach { pc.addIceCandidate(it) }
        pendingIce.clear()
    }

    // ---- media controls ----------------------------------------------------------------------------------------

    override fun setMicEnabled(enabled: Boolean) {
        audioTrack?.setEnabled(enabled)
    }

    override fun setCameraEnabled(enabled: Boolean) {
        cameraWanted = enabled
        videoTrack?.setEnabled(enabled)
        applyCapture() // when the camera is off, the camera hardware is released too
    }

    override fun setVideoPaused(paused: Boolean) {
        videoPaused = paused
        videoTrack?.setEnabled(cameraWanted && !paused)
        applyCapture()
    }

    override fun switchCamera(onDone: (Facing?) -> Unit) {
        val cap = capturer
        if (cap == null) {
            onDone(null)
            return
        }
        cap.switchCamera(object : CameraVideoCapturer.CameraSwitchHandler {
            override fun onCameraSwitchDone(isFrontCamera: Boolean) {
                facing = if (isFrontCamera) Facing.FRONT else Facing.BACK
                onDone(facing)
            }

            override fun onCameraSwitchError(errorDescription: String?) {
                Log.w(TAG, "switchCamera failed: $errorDescription")
                onDone(null)
            }
        })
    }

    /** Camera runs only while the person wants it and the app is visible. */
    private fun applyCapture() {
        val cap = capturer ?: return
        val shouldRun = cameraWanted && !videoPaused
        try {
            if (shouldRun && !capturing) {
                cap.startCapture(WIDTH, HEIGHT, FPS)
                capturing = true
            } else if (!shouldRun && capturing) {
                cap.stopCapture()
                capturing = false
            }
        } catch (e: Exception) {
            Log.w(TAG, "capture change failed: $e")
        }
    }

    // ---- release -----------------------------------------------------------------------------------------------

    /** Frees everything in the order WebRTC needs: views let go of the tracks, then capturer, connection, tracks, sources, factory. */
    override fun release() {
        VideoSinks.setTrack(VideoKind.LOCAL, null)
        VideoSinks.setTrack(VideoKind.REMOTE, null)
        try {
            capturer?.let {
                runCatching { if (capturing) it.stopCapture() }
                it.dispose()
                RtcCounters.videoCapturers.decrementAndGet()
            }
            capturer = null
            capturing = false
            peerConnection?.let {
                runCatching { it.close() }
                it.dispose()
                RtcCounters.peerConnections.decrementAndGet()
            }
            peerConnection = null
            videoTrack?.let { it.dispose(); RtcCounters.localVideoTracks.decrementAndGet() }
            videoTrack = null
            remoteVideo = null // owned and disposed by the peer connection
            RtcCounters.remoteVideoTracks.set(0)
            videoSource?.let { it.dispose(); RtcCounters.videoSources.decrementAndGet() }
            videoSource = null
            textureHelper?.dispose()
            textureHelper = null
            audioTrack?.let { it.dispose(); RtcCounters.localAudioTracks.decrementAndGet() }
            audioTrack = null
            audioSource?.let { it.dispose(); RtcCounters.audioSources.decrementAndGet() }
            audioSource = null
            factory?.dispose()
            factory = null
            audioDeviceModule?.release()
            audioDeviceModule = null
        } catch (t: Throwable) {
            Log.w(TAG, "release hit an error but continued: $t")
        }
        remoteDescriptionSet = false
        pendingIce.clear()
        cameraWanted = false
        videoPaused = false
    }

    // ---- callbacks from WebRTC ---------------------------------------------------------------------------------

    private val observer = object : PeerConnection.Observer {
        override fun onIceCandidate(candidate: IceCandidate) {
            listener?.onLocalIceCandidate(candidate.sdpMid, candidate.sdpMLineIndex, candidate.sdp)
        }

        override fun onIceConnectionChange(newState: PeerConnection.IceConnectionState) {
            val mapped = when (newState) {
                PeerConnection.IceConnectionState.NEW -> IceState.NEW
                PeerConnection.IceConnectionState.CHECKING -> IceState.CHECKING
                PeerConnection.IceConnectionState.CONNECTED, PeerConnection.IceConnectionState.COMPLETED -> IceState.CONNECTED
                PeerConnection.IceConnectionState.DISCONNECTED -> IceState.DISCONNECTED
                PeerConnection.IceConnectionState.FAILED -> IceState.FAILED
                PeerConnection.IceConnectionState.CLOSED -> IceState.CLOSED
            }
            listener?.onIceState(mapped)
        }

        override fun onTrack(transceiver: RtpTransceiver) {
            val track = transceiver.receiver.track()
            if (track is VideoTrack) attachRemote(track)
        }

        override fun onAddTrack(receiver: RtpReceiver, streams: Array<out MediaStream>) {
            val track = receiver.track()
            if (track is VideoTrack) attachRemote(track)
        }

        override fun onSignalingChange(state: PeerConnection.SignalingState) {}
        override fun onIceConnectionReceivingChange(receiving: Boolean) {}
        override fun onIceGatheringChange(state: PeerConnection.IceGatheringState) {}
        override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>) {}
        override fun onAddStream(stream: MediaStream) {}
        override fun onRemoveStream(stream: MediaStream) {}
        override fun onDataChannel(channel: org.webrtc.DataChannel) {}
        override fun onRenegotiationNeeded() {}
    }

    private fun attachRemote(track: VideoTrack) {
        if (remoteVideo === track) return
        remoteVideo = track
        RtcCounters.remoteVideoTracks.set(1)
        track.setEnabled(true)
        VideoSinks.setTrack(VideoKind.REMOTE, track)
    }

    private val cameraEvents = object : CameraVideoCapturer.CameraEventsHandler {
        override fun onCameraError(errorDescription: String?) {
            Log.w(TAG, "camera error: $errorDescription")
            listener?.onCameraLost()
        }

        override fun onCameraDisconnected() {
            Log.w(TAG, "camera disconnected")
            listener?.onCameraLost()
        }

        override fun onCameraFreezed(errorDescription: String?) {
            Log.w(TAG, "camera freezed: $errorDescription")
        }

        override fun onCameraOpening(cameraName: String?) {}
        override fun onFirstFrameAvailable() {}
        override fun onCameraClosed() {}
    }

    private open class SdpAdapter(private val label: String) : SdpObserver {
        override fun onCreateSuccess(desc: SessionDescription) {}
        override fun onSetSuccess() {}
        override fun onCreateFailure(error: String?) { Log.w(TAG, "$label failed: $error") }
        override fun onSetFailure(error: String?) { Log.w(TAG, "$label failed: $error") }
    }

    companion object {
        private const val TAG = "P2PCallRtc"
        private const val STREAM_ID = "p2pcall-stream"
        private const val WIDTH = 640
        private const val HEIGHT = 480
        private const val FPS = 30
    }
}
