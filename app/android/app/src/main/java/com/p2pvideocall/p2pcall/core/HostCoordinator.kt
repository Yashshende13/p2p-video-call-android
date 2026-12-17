package com.p2pvideocall.p2pcall.core

/**
 * Host side. Owns the room: accepts one Client at a time, validates the room ID, keeps a dropped Client's place for a
 * grace period (so a short network loss resumes the same session) and runs the call through [leg].
 */
class HostCoordinator(
    private val transport: HostTransport,
    engine: RtcEngine,
    private val scheduler: Scheduler,
    private val config: Config,
    private val events: CoordinatorEvents,
    private val hostName: String,
    private val roomIdFactory: () -> String
) : HostTransport.Listener {

    private var roomId: String? = null
    private var running = false

    private var clientConn: Int? = null
    private var clientId: String? = null
    private var clientName: String? = null
    private var graceTimer: Cancelable? = null
    private val pendingJoin = HashMap<Int, Cancelable>()

    val leg = CallLeg(
        isHostSide = true, engine = engine, scheduler = scheduler, config = config, events = events,
        sendSignal = { sig -> sendToClient(sig) },
        selfName = { hostName }
    )

    val isRunning: Boolean get() = running
    val currentRoomId: String? get() = roomId
    val peerName: String? get() = clientName
    val peerConnected: Boolean get() = clientConn != null

    init {
        transport.listener = this
    }

    /** Blocking (binds the port). Call from any thread except the scheduler. Returns the port. */
    fun start(port: Int): Int {
        if (running) throw P2PException(ErrorCode.ALREADY_RUNNING, "The server is already running")
        val boundPort = transport.start(port) // throws PORT_IN_USE
        roomId = roomIdFactory()
        running = true
        return boundPort
    }

    fun stop() = scheduler.post { stopNow() }

    /** Same as [stop] but waits for it, used when the module is destroyed. */
    fun stopNow() {
        if (!running) return
        running = false
        leg.shutdown(CallEndReason.HOST_STOPPED, "HOST_STOPPED", notifyRemote = true)
        clientConn?.let {
            transport.send(it, Signal.HostClosing)
            transport.close(it, clean = true, reason = "host-stopped")
        }
        pendingJoin.values.forEach { it.cancel() }
        pendingJoin.clear()
        graceTimer?.cancel(); graceTimer = null
        clientConn = null; clientId = null; clientName = null
        transport.stop()
        roomId = null
    }

    // ---- HostTransport.Listener (called from socket threads, so everything is re-posted) -----------------------

    override fun onConnected(connId: Int) = scheduler.post {
        if (!running) return@post
        // a socket that never says "join" is closed
        pendingJoin[connId] = scheduler.postDelayed(config.joinTimeoutMs) {
            pendingJoin.remove(connId)
            if (connId != clientConn) transport.close(connId, clean = false, reason = "no-join")
        }
    }

    override fun onMessage(connId: Int, signal: Signal) = scheduler.post {
        if (!running) return@post
        if (signal is Signal.Join) {
            onJoin(connId, signal)
            return@post
        }
        if (connId != clientConn) return@post // not joined: ignore everything else
        when (signal) {
            is Signal.CallRequest -> leg.onCallRequest(signal)
            else -> leg.onSignal(signal)
        }
    }

    override fun onDisconnected(connId: Int, clean: Boolean) = scheduler.post {
        pendingJoin.remove(connId)?.cancel()
        if (!running || connId != clientConn) return@post // an old socket of a Client that already came back
        clientConn = null
        events.onPeerState(false, clientName, false)
        if (clean) {
            forgetClient()
            if (leg.isBusy) leg.onPeerGone() // left without ending the call
        } else {
            leg.onSignalingLost()
            graceTimer?.cancel()
            graceTimer = scheduler.postDelayed(config.graceMs) {
                graceTimer = null
                forgetClient()
                leg.onPeerGone()
            }
        }
    }

    // ---- joining -----------------------------------------------------------------------------------------------

    private fun onJoin(connId: Int, join: Signal.Join) {
        pendingJoin.remove(connId)?.cancel()
        val reject = when {
            join.version != PROTOCOL_VERSION -> "BAD_VERSION"
            join.roomId != roomId -> ErrorCode.WRONG_ROOM
            clientId != null && clientId != join.clientId -> ErrorCode.ROOM_FULL
            else -> null
        }
        if (reject != null) {
            transport.send(connId, Signal.JoinRejected(reject))
            transport.close(connId, clean = true, reason = reject)
            return
        }
        val resumed = clientId == join.clientId
        val old = clientConn
        if (old != null && old != connId) {
            // the same Client came back before the Host noticed the old socket was dead
            clientConn = connId
            transport.close(old, clean = false, reason = "replaced")
        }
        graceTimer?.cancel(); graceTimer = null
        leg.markSignalingUp()
        clientConn = connId
        clientId = join.clientId
        clientName = join.name
        val hostHasCall = resumed && leg.isLive
        transport.send(connId, Signal.Joined(roomId!!, hostName, join.clientId, resumed, if (hostHasCall) leg.callId else null))
        events.onPeerState(true, clientName, resumed)
        if (resumed) leg.onSignalingRestored(hostHasCall)
    }

    private fun forgetClient() {
        clientId = null
        clientName = null
    }

    private fun sendToClient(signal: Signal): Boolean {
        val c = clientConn ?: return false
        return transport.send(c, signal)
    }
}
