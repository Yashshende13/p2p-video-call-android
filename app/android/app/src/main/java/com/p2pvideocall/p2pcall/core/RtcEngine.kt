package com.p2pvideocall.p2pcall.core

interface RtcEngineListener {
    /** [type] is "offer" or "answer". */
    fun onLocalDescription(type: String, sdp: String)
    fun onLocalIceCandidate(sdpMid: String?, sdpMLineIndex: Int, candidate: String)
    fun onIceState(state: IceState)
    fun onEngineError(message: String)
    /** The camera stopped working (taken by another app, unplugged, error). The call goes on as audio-only. */
    fun onCameraLost() {}
}

/**
 * What the call logic needs from WebRTC. The real implementation (rtc/WebRtcEngine.kt) uses the Android WebRTC SDK;
 * tests use a fake. Methods are called from the scheduler thread only. Callbacks may come from any thread.
 */
interface RtcEngine {
    var listener: RtcEngineListener?
    val hasCamera: Boolean
    val facing: Facing

    /** Creates the peer connection and the local tracks. Returns false if that was impossible. */
    fun prepare(isOfferer: Boolean, wantVideo: Boolean, micOn: Boolean, cameraOn: Boolean): Boolean
    fun createOffer(iceRestart: Boolean)
    /** Sets the remote offer, then creates the answer and reports it with onLocalDescription("answer"). */
    fun applyRemoteOffer(sdp: String)
    fun applyRemoteAnswer(sdp: String)
    fun addRemoteIceCandidate(sdpMid: String?, sdpMLineIndex: Int, candidate: String)

    fun setMicEnabled(enabled: Boolean)
    fun setCameraEnabled(enabled: Boolean)
    /** App in background: stop the camera without changing what the person chose. */
    fun setVideoPaused(paused: Boolean)
    fun switchCamera(onDone: (Facing?) -> Unit)

    /** Frees camera, microphone, tracks and the peer connection. Safe to call twice. */
    fun release()
}
