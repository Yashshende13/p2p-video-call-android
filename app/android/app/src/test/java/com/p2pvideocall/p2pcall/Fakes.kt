package com.p2pvideocall.p2pcall

import com.p2pvideocall.p2pcall.core.CallEndReason
import com.p2pvideocall.p2pcall.core.CallState
import com.p2pvideocall.p2pcall.core.ConnectionState
import com.p2pvideocall.p2pcall.core.CoordinatorEvents
import com.p2pvideocall.p2pcall.core.Facing
import com.p2pvideocall.p2pcall.core.IceState
import com.p2pvideocall.p2pcall.core.MediaInfo
import com.p2pvideocall.p2pcall.core.RemoteMedia
import com.p2pvideocall.p2pcall.core.RtcEngine
import com.p2pvideocall.p2pcall.core.RtcEngineListener
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger

/** Stands in for WebRTC: produces fake SDP and candidates and records what the call logic asks of it. */
class FakeEngine(private val name: String) : RtcEngine {
    override var listener: RtcEngineListener? = null
    override var hasCamera: Boolean = true
    override var facing: Facing = Facing.FRONT

    val prepared = AtomicInteger()
    val released = AtomicInteger()
    val offersCreated = CopyOnWriteArrayList<Boolean>() // iceRestart flag of each
    val remoteOffers = CopyOnWriteArrayList<String>()
    val remoteAnswers = CopyOnWriteArrayList<String>()
    val remoteIce = CopyOnWriteArrayList<String>()
    val micChanges = CopyOnWriteArrayList<Boolean>()
    val cameraChanges = CopyOnWriteArrayList<Boolean>()
    val pauseChanges = CopyOnWriteArrayList<Boolean>()
    @Volatile var lastPrepare: String = ""
    @Volatile var failPrepare = false
    private val seq = AtomicInteger()

    override fun prepare(isOfferer: Boolean, wantVideo: Boolean, micOn: Boolean, cameraOn: Boolean): Boolean {
        if (failPrepare) return false
        prepared.incrementAndGet()
        lastPrepare = "offerer=$isOfferer video=$wantVideo mic=$micOn camera=$cameraOn"
        return true
    }

    override fun createOffer(iceRestart: Boolean) {
        offersCreated.add(iceRestart)
        listener?.onLocalDescription("offer", "OFFER-$name-${seq.incrementAndGet()}")
        listener?.onLocalIceCandidate("0", 0, "cand-$name-${seq.incrementAndGet()}")
    }

    override fun applyRemoteOffer(sdp: String) {
        remoteOffers.add(sdp)
        listener?.onLocalDescription("answer", "ANSWER-$name-${seq.incrementAndGet()}")
        listener?.onLocalIceCandidate("0", 0, "cand-$name-${seq.incrementAndGet()}")
    }

    override fun applyRemoteAnswer(sdp: String) { remoteAnswers.add(sdp) }
    override fun addRemoteIceCandidate(sdpMid: String?, sdpMLineIndex: Int, candidate: String) { remoteIce.add(candidate) }
    override fun setMicEnabled(enabled: Boolean) { micChanges.add(enabled) }
    override fun setCameraEnabled(enabled: Boolean) { cameraChanges.add(enabled) }
    override fun setVideoPaused(paused: Boolean) { pauseChanges.add(paused) }
    override fun switchCamera(onDone: (Facing?) -> Unit) {
        facing = if (facing == Facing.FRONT) Facing.BACK else Facing.FRONT
        onDone(facing)
    }
    override fun release() { released.incrementAndGet() }

    fun ice(state: IceState) = listener?.onIceState(state)
}

/** Writes every event as one line so a test can wait for "call:ACTIVE" and so on. */
class RecordingEvents : CoordinatorEvents {
    val log = CopyOnWriteArrayList<String>()
    val media = CopyOnWriteArrayList<Pair<MediaInfo, RemoteMedia>>()
    val errors = CopyOnWriteArrayList<String>()

    override fun onConnectionState(state: ConnectionState, detail: String?, attempt: Int, maxAttempts: Int, nextRetryMs: Long) {
        log.add("conn:${state.name}")
        if (state == ConnectionState.RECONNECTING && attempt > 0) log.add("conn:RECONNECTING#$attempt")
        if (detail != null) log.add("conn:${state.name}:$detail")
    }
    override fun onPeerState(connected: Boolean, name: String?, resumed: Boolean) {
        log.add("peer:$connected" + if (resumed) ":resumed" else "")
    }
    override fun onIncomingCall(callId: String, from: String) { log.add("incoming:$from") }
    override fun onCallState(state: CallState, callId: String?, reason: CallEndReason?, detail: String?) {
        log.add("call:${state.name}" + (reason?.let { ":${it.name}" } ?: ""))
        if (detail != null) log.add("call:${state.name}:detail:$detail")
    }
    override fun onMediaState(local: MediaInfo, remote: RemoteMedia) { media.add(local to remote) }
    override fun onError(code: String, message: String) { errors.add("$code:$message") }

    fun mark() = log.size
    fun has(text: String, from: Int = 0) = log.drop(from).contains(text)
    fun count(text: String) = log.count { it == text }
    fun await(text: String, from: Int = 0, timeoutMs: Long = 5_000): Boolean {
        val end = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < end) {
            if (has(text, from)) return true
            Thread.sleep(10)
        }
        return false
    }
}

fun awaitCondition(timeoutMs: Long = 5_000, cond: () -> Boolean): Boolean {
    val end = System.currentTimeMillis() + timeoutMs
    while (System.currentTimeMillis() < end) {
        if (cond()) return true
        Thread.sleep(10)
    }
    return cond()
}
