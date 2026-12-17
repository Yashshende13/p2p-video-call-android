package com.p2pvideocall.p2pcall.core

import java.util.UUID

/**
 * Everything about ONE call, shared by Host and Client: ringing, offer/answer/ICE relay, media state, ICE recovery and
 * clean-up. The Client is always the offerer and the only side that restarts ICE; the Host answers.
 *
 * Thread rule: every public method and every callback runs on the [Scheduler] thread. Engine callbacks are re-posted.
 */
class CallLeg(
    private val isHostSide: Boolean,
    private val engine: RtcEngine,
    private val scheduler: Scheduler,
    private val config: Config,
    private val events: CoordinatorEvents,
    private val sendSignal: (Signal) -> Boolean,
    private val selfName: () -> String
) : RtcEngineListener {

    var state: CallState = CallState.IDLE
        private set
    var callId: String? = null
        private set
    var remote: RemoteMedia = RemoteMedia(mic = true, camera = true, backgrounded = false)
        private set

    private var micOn = true
    private var cameraOn = true      // what the person chose
    private var cameraAllowed = true // permission and hardware
    private var backgrounded = false
    private var signalingUp = true
    private var everActive = false
    private var restartPending = false
    private var restartCount = 0
    private var lastOfferWasRestart = false

    private var ringTimer: Cancelable? = null
    private var connectTimer: Cancelable? = null
    private var iceWaitTimer: Cancelable? = null
    private var restartTimer: Cancelable? = null
    private var recoveryTimer: Cancelable? = null

    init {
        engine.listener = this
    }

    val isBusy: Boolean get() = state != CallState.IDLE && state != CallState.ENDED
    val isLive: Boolean get() = state == CallState.CONNECTING || state == CallState.ACTIVE || state == CallState.RECONNECTING

    fun localMedia() = MediaInfo(micOn, cameraOn && cameraAllowed, engine.facing)

    // ---- starting a call ---------------------------------------------------------------------------------------

    /** Client: ask the Host to ring. */
    fun startOutgoing(): String {
        if (isBusy) throw P2PException(ErrorCode.BUSY, "A call is already in progress")
        val id = UUID.randomUUID().toString()
        callId = id
        resetMediaDefaults()
        setState(CallState.OUTGOING_RINGING)
        if (!sendSignal(Signal.CallRequest(id, selfName()))) {
            finish(CallEndReason.NETWORK_LOST, "SEND_FAILED", notifyRemote = false)
            throw P2PException(ErrorCode.NOT_CONNECTED, "Not connected to the Host")
        }
        ringTimer = scheduler.postDelayed(config.ringTimeoutMs) {
            if (state == CallState.OUTGOING_RINGING) {
                callId?.let { sendSignal(Signal.CallEnd(it, "NO_ANSWER")) }
                finish(CallEndReason.REJECTED, "NO_ANSWER", notifyRemote = false)
            }
        }
        return id
    }

    /** Host: the Client asked for a call. */
    fun onCallRequest(s: Signal.CallRequest) {
        if (isBusy) {
            sendSignal(Signal.CallRejected(s.callId, "BUSY"))
            return
        }
        callId = s.callId
        resetMediaDefaults()
        setState(CallState.INCOMING_RINGING)
        events.onIncomingCall(s.callId, s.from)
        ringTimer = scheduler.postDelayed(config.ringTimeoutMs) {
            if (state == CallState.INCOMING_RINGING) reject("NO_ANSWER")
        }
    }

    /** Host: accept the ringing call. [cameraPermitted] false means audio-only. */
    fun accept(cameraPermitted: Boolean) {
        val id = callId
        if (state != CallState.INCOMING_RINGING || id == null) throw P2PException(ErrorCode.NO_CALL, "No incoming call")
        cancel(ringTimer); ringTimer = null
        cameraAllowed = cameraPermitted && engine.hasCamera
        cameraOn = cameraAllowed
        if (!engine.prepare(isOfferer = false, wantVideo = cameraAllowed, micOn = micOn, cameraOn = cameraOn)) {
            sendSignal(Signal.CallRejected(id, "ERROR"))
            finish(CallEndReason.ERROR, "ENGINE_PREPARE_FAILED", notifyRemote = false)
            throw P2PException(ErrorCode.INTERNAL, "Could not start the camera or microphone")
        }
        sendSignal(Signal.CallAccepted(id))
        setState(CallState.CONNECTING)
        startConnectTimer()
    }

    fun reject(reason: String = "REJECTED") {
        val id = callId
        if (state != CallState.INCOMING_RINGING || id == null) throw P2PException(ErrorCode.NO_CALL, "No incoming call")
        sendSignal(Signal.CallRejected(id, reason))
        finish(CallEndReason.REJECTED, "LOCAL_REJECT", notifyRemote = false)
    }

    /** Client side, called by the coordinator once the Host has accepted. [cameraPermitted] false means audio-only. */
    fun setCameraPermission(cameraPermitted: Boolean) {
        cameraAllowed = cameraPermitted && engine.hasCamera
        cameraOn = cameraAllowed
    }

    // ---- signals from the other phone --------------------------------------------------------------------------

    fun onSignal(s: Signal) {
        when (s) {
            is Signal.CallAccepted -> if (s.callId == callId && state == CallState.OUTGOING_RINGING) onAccepted()
            is Signal.CallRejected -> if (s.callId == callId && state == CallState.OUTGOING_RINGING) {
                finish(CallEndReason.REJECTED, s.reason, notifyRemote = false)
            }
            is Signal.Offer -> if (s.callId == callId && isLive) engine.applyRemoteOffer(s.sdp)
            is Signal.Answer -> if (s.callId == callId && isLive) engine.applyRemoteAnswer(s.sdp)
            is Signal.Ice -> if (s.callId == callId && isLive) engine.addRemoteIceCandidate(s.sdpMid, s.sdpMLineIndex, s.candidate)
            is Signal.CallEnd -> if (s.callId == callId && isBusy) {
                val reason = when (s.reason) {
                    "HOST_STOPPED" -> CallEndReason.HOST_STOPPED
                    "NETWORK_LOST" -> CallEndReason.NETWORK_LOST
                    "NO_ANSWER" -> CallEndReason.REJECTED
                    else -> CallEndReason.REMOTE_HANGUP
                }
                finish(reason, s.reason, notifyRemote = false)
            }
            is Signal.MediaState -> if (s.callId == callId && isLive) {
                remote = RemoteMedia(s.mic, s.camera, s.backgrounded)
                events.onMediaState(localMedia(), remote)
            }
            else -> Unit
        }
    }

    private fun onAccepted() {
        cancel(ringTimer); ringTimer = null
        setState(CallState.CONNECTING)
        if (!engine.prepare(isOfferer = true, wantVideo = cameraAllowed, micOn = micOn, cameraOn = cameraOn)) {
            callId?.let { sendSignal(Signal.CallEnd(it, "ERROR")) }
            finish(CallEndReason.ERROR, "ENGINE_PREPARE_FAILED", notifyRemote = false)
            return
        }
        startConnectTimer()
        lastOfferWasRestart = false
        engine.createOffer(iceRestart = false)
    }

    // ---- local controls ----------------------------------------------------------------------------------------

    fun hangUp() {
        val id = callId ?: return
        if (!isBusy) return
        finish(CallEndReason.LOCAL_HANGUP, "LOCAL_HANGUP", notifyRemote = true, id = id)
    }

    /** The Host is stopping or the Client is leaving: end quietly with a reason the other side understands. */
    fun shutdown(reason: CallEndReason, wireReason: String, notifyRemote: Boolean) {
        if (!isBusy) return
        finish(reason, wireReason, notifyRemote)
    }

    fun setMic(enabled: Boolean) {
        micOn = enabled
        engine.setMicEnabled(enabled)
        sendMedia()
        events.onMediaState(localMedia(), remote)
    }

    fun setCamera(enabled: Boolean) {
        if (!cameraAllowed) throw P2PException(ErrorCode.BAD_STATE, "No camera available for this call")
        cameraOn = enabled
        engine.setCameraEnabled(enabled)
        sendMedia()
        events.onMediaState(localMedia(), remote)
    }

    fun switchCamera(onDone: (Facing?) -> Unit) {
        if (!cameraAllowed) throw P2PException(ErrorCode.BAD_STATE, "No camera available for this call")
        engine.switchCamera { facing ->
            scheduler.post {
                events.onMediaState(localMedia(), remote)
                onDone(facing)
            }
        }
    }

    /** App went to the background or came back. Video is paused, audio goes on. */
    fun setBackgrounded(value: Boolean) {
        if (backgrounded == value) return
        backgrounded = value
        if (isLive) {
            engine.setVideoPaused(value)
            sendMedia()
        }
    }

    // ---- connection of the signaling socket --------------------------------------------------------------------

    fun onSignalingLost() {
        signalingUp = false
    }

    /** Every successful join (new session or resumed) means the socket works. Without this a later session would inherit "down". */
    fun markSignalingUp() {
        signalingUp = true
    }

    /**
     * The socket is back. [hostHasCall] is what the Host says about the call after a resume.
     * The Client restarts ICE if the media path is not healthy.
     */
    fun onSignalingRestored(hostHasCall: Boolean) {
        signalingUp = true
        if (!isLive) return
        if (!hostHasCall) {
            finish(CallEndReason.PEER_LEFT, "HOST_LOST_CALL", notifyRemote = false)
            return
        }
        sendMedia()
        if (restartPending || state == CallState.RECONNECTING) tryIceRestart()
    }

    /** Host: the Client did not come back within the grace period. */
    fun onPeerGone() {
        if (isBusy) finish(CallEndReason.PEER_LEFT, "PEER_LEFT", notifyRemote = false)
    }

    // ---- engine callbacks (any thread -> scheduler) ------------------------------------------------------------

    override fun onLocalDescription(type: String, sdp: String) = scheduler.post {
        val id = callId ?: return@post
        if (!isLive) return@post
        if (type == "offer") sendSignal(Signal.Offer(id, sdp, lastOfferWasRestart))
        else sendSignal(Signal.Answer(id, sdp))
    }

    override fun onLocalIceCandidate(sdpMid: String?, sdpMLineIndex: Int, candidate: String) = scheduler.post {
        val id = callId ?: return@post
        if (isLive && signalingUp) sendSignal(Signal.Ice(id, sdpMid, sdpMLineIndex, candidate))
    }

    override fun onIceState(state: IceState) = scheduler.post { handleIce(state) }

    override fun onEngineError(message: String) = scheduler.post {
        if (isBusy) {
            callId?.let { sendSignal(Signal.CallEnd(it, "ERROR")) }
            finish(CallEndReason.ERROR, message, notifyRemote = false)
        }
    }

    override fun onCameraLost() = scheduler.post {
        if (!isLive || !cameraAllowed) return@post
        cameraAllowed = false
        cameraOn = false
        sendMedia()
        events.onMediaState(localMedia(), remote)
    }

    // ---- ICE handling ------------------------------------------------------------------------------------------

    private fun handleIce(ice: IceState) {
        if (!isLive) return
        when (ice) {
            IceState.CONNECTED -> {
                cancel(connectTimer); connectTimer = null
                cancel(iceWaitTimer); iceWaitTimer = null
                cancel(restartTimer); restartTimer = null
                cancel(recoveryTimer); recoveryTimer = null
                restartCount = 0
                restartPending = false
                everActive = true
                if (state != CallState.ACTIVE) setState(CallState.ACTIVE)
                sendMedia()
                events.onMediaState(localMedia(), remote)
            }
            IceState.DISCONNECTED -> {
                if (state == CallState.ACTIVE) {
                    setState(CallState.RECONNECTING, "ICE_DISCONNECTED")
                    startRecoveryTimer()
                    // a short blip often heals alone: wait before restarting
                    cancel(iceWaitTimer)
                    iceWaitTimer = scheduler.postDelayed(config.iceDisconnectWaitMs) { tryIceRestart() }
                }
            }
            IceState.FAILED -> {
                if (!everActive) {
                    // never connected at all: the phones cannot reach each other (different network, client isolation)
                    callId?.let { sendSignal(Signal.CallEnd(it, "NETWORK_LOST")) }
                    finish(CallEndReason.NETWORK_LOST, "NO_ROUTE", notifyRemote = false)
                } else {
                    if (state != CallState.RECONNECTING) setState(CallState.RECONNECTING, "ICE_FAILED")
                    startRecoveryTimer()
                    tryIceRestart()
                }
            }
            else -> Unit
        }
    }

    private fun startConnectTimer() {
        cancel(connectTimer)
        connectTimer = scheduler.postDelayed(config.callRecoveryMs) {
            if (state == CallState.CONNECTING) {
                callId?.let { sendSignal(Signal.CallEnd(it, "NETWORK_LOST")) }
                finish(CallEndReason.NETWORK_LOST, "CONNECT_TIMEOUT", notifyRemote = false)
            }
        }
    }

    private fun startRecoveryTimer() {
        if (recoveryTimer != null) return
        recoveryTimer = scheduler.postDelayed(config.callRecoveryMs) {
            recoveryTimer = null
            if (state == CallState.RECONNECTING) {
                callId?.let { sendSignal(Signal.CallEnd(it, "NETWORK_LOST")) }
                finish(CallEndReason.NETWORK_LOST, "RECOVERY_TIMEOUT", notifyRemote = false)
            }
        }
    }

    private fun tryIceRestart() {
        if (!isLive || isHostSide) return // the Host waits for the Client's new offer
        if (!signalingUp) {
            restartPending = true
            return
        }
        restartPending = false
        restartCount++
        lastOfferWasRestart = true
        engine.createOffer(iceRestart = true)
        cancel(restartTimer)
        restartTimer = scheduler.postDelayed(config.iceRestartIntervalMs) {
            if (state == CallState.RECONNECTING) tryIceRestart()
        }
    }

    // ---- helpers -----------------------------------------------------------------------------------------------

    private fun sendMedia() {
        val id = callId ?: return
        sendSignal(Signal.MediaState(id, micOn, cameraOn && cameraAllowed, backgrounded))
    }

    private fun resetMediaDefaults() {
        micOn = true
        cameraAllowed = engine.hasCamera
        cameraOn = cameraAllowed
        backgrounded = false
        everActive = false
        restartPending = false
        restartCount = 0
        lastOfferWasRestart = false
        remote = RemoteMedia(mic = true, camera = true, backgrounded = false)
    }

    private fun setState(next: CallState, detail: String? = null) {
        state = next
        events.onCallState(next, callId, null, detail)
    }

    /** The single exit of every call: cancels timers, frees the engine, tells the UI "ended" then "idle". */
    private fun finish(reason: CallEndReason, detail: String, notifyRemote: Boolean, id: String? = callId) {
        if (notifyRemote && id != null) sendSignal(Signal.CallEnd(id, if (reason == CallEndReason.LOCAL_HANGUP) "LOCAL_HANGUP" else detail))
        listOf(ringTimer, connectTimer, iceWaitTimer, restartTimer, recoveryTimer).forEach { cancel(it) }
        ringTimer = null; connectTimer = null; iceWaitTimer = null; restartTimer = null; recoveryTimer = null
        engine.release()
        val ended = callId
        state = CallState.ENDED
        events.onCallState(CallState.ENDED, ended, reason, detail)
        callId = null
        state = CallState.IDLE
        everActive = false
        restartPending = false
        backgrounded = false
        events.onCallState(CallState.IDLE, null)
    }

    private fun cancel(c: Cancelable?) {
        c?.cancel()
    }
}
