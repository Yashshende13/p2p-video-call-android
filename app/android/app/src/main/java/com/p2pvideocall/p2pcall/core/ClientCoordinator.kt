package com.p2pvideocall.p2pcall.core

fun interface ConnectCallback {
    fun onResult(ok: Boolean, code: String?, message: String?)
}

/**
 * Client side. Connects to the Host, joins the room, and when the socket drops by accident it reconnects by itself
 * (back-off, same client id so the Host resumes the session) until the time budget is used up.
 */
class ClientCoordinator(
    private val transportFactory: () -> ClientTransport,
    engine: RtcEngine,
    private val scheduler: Scheduler,
    private val config: Config,
    private val events: CoordinatorEvents,
    private val clientName: String,
    private val clientId: String,
    private val nowMs: () -> Long = { System.nanoTime() / 1_000_000 }
) {
    var connection: ConnectionState = ConnectionState.IDLE
        private set

    private var transport: ClientTransport? = null
    private var generation = 0 // ignores callbacks of transports that were replaced
    private var target: Triple<String, Int, String>? = null // ip, port, roomId
    private var onConnect: ConnectCallback? = null
    private var joinedOnce = false
    private var userClosing = false
    private var hostClosing = false

    private var joinTimer: Cancelable? = null
    private var retryTimer: Cancelable? = null
    private var attempt = 0
    private var reconnectStartedAt = 0L

    val leg = CallLeg(
        isHostSide = false, engine = engine, scheduler = scheduler, config = config, events = events,
        sendSignal = { sig -> transport?.send(sig) ?: false },
        selfName = { clientName }
    )

    val hostRoomId: String? get() = target?.third

    // ---- API (call on the scheduler thread) --------------------------------------------------------------------

    fun connect(ip: String, port: Int, roomId: String, callback: ConnectCallback) {
        if (connection == ConnectionState.CONNECTING || connection == ConnectionState.CONNECTED ||
            connection == ConnectionState.RECONNECTING
        ) {
            callback.onResult(false, ErrorCode.BAD_STATE, "Already connected or connecting")
            return
        }
        target = Triple(ip, port, roomId)
        onConnect = callback
        joinedOnce = false
        userClosing = false
        hostClosing = false
        attempt = 0
        setConnection(ConnectionState.CONNECTING)
        openTransport()
    }

    /** The person leaves the room. No reconnect. */
    fun disconnect() {
        userClosing = true
        cancelTimers()
        leg.shutdown(CallEndReason.LOCAL_HANGUP, "LOCAL_HANGUP", notifyRemote = true)
        closeTransport(clean = true, reason = "bye")
        pendingConnectFail(ErrorCode.NOT_CONNECTED, "Disconnected")
        joinedOnce = false
        setConnection(ConnectionState.IDLE)
    }

    fun startCall(cameraPermitted: Boolean): String {
        if (connection != ConnectionState.CONNECTED) throw P2PException(ErrorCode.NOT_CONNECTED, "Not connected to a Host")
        leg.setCameraPermission(cameraPermitted)
        return leg.startOutgoing()
    }

    /** The phone got a network again: do not wait for the next back-off step. */
    fun onNetworkAvailable() {
        if (connection == ConnectionState.RECONNECTING && retryTimer != null) {
            retryTimer?.cancel(); retryTimer = null
            attemptReconnect()
        }
    }

    fun shutdownNow() {
        userClosing = true
        cancelTimers()
        leg.shutdown(CallEndReason.LOCAL_HANGUP, "LOCAL_HANGUP", notifyRemote = false)
        closeTransport(clean = true, reason = "bye")
        connection = ConnectionState.IDLE
    }

    // ---- connecting --------------------------------------------------------------------------------------------

    private fun openTransport() {
        val (ip, port, _) = target ?: return
        val gen = ++generation
        val t = try {
            transportFactory()
        } catch (e: Exception) {
            // could not even create the socket: treat it like a refused connection so retry and give-up logic still run
            transport = null
            scheduler.post { if (gen == generation) handleClosed(false, "HOST_UNREACHABLE") }
            return
        }
        transport = t
        t.listener = object : ClientTransport.Listener {
            override fun onOpen() = scheduler.post { if (gen == generation) sendJoin() }
            override fun onMessage(signal: Signal) = scheduler.post { if (gen == generation) handle(signal) }
            override fun onClosed(clean: Boolean, reason: String) = scheduler.post { if (gen == generation) handleClosed(clean, reason) }
        }
        joinTimer?.cancel()
        joinTimer = scheduler.postDelayed(config.joinTimeoutMs) {
            if (gen == generation && connection != ConnectionState.CONNECTED) {
                closeTransport(clean = false, reason = "join-timeout")
                handleClosed(clean = false, reason = "TIMEOUT")
            }
        }
        try {
            t.connect(ip, port)
        } catch (e: Exception) {
            scheduler.post { if (gen == generation) handleClosed(false, "HOST_UNREACHABLE") }
        }
    }

    private fun sendJoin() {
        val (_, _, roomId) = target ?: return
        transport?.send(Signal.Join(roomId, clientId, clientName))
    }

    private fun handle(signal: Signal) {
        when (signal) {
            is Signal.Joined -> onJoined(signal)
            is Signal.JoinRejected -> onRejected(signal)
            Signal.HostClosing -> {
                hostClosing = true
                cancelTimers()
                leg.shutdown(CallEndReason.HOST_STOPPED, "HOST_STOPPED", notifyRemote = false)
                closeTransport(clean = true, reason = "host-closing")
                setConnection(ConnectionState.DISCONNECTED, "HOST_STOPPED")
            }
            else -> leg.onSignal(signal)
        }
    }

    private fun onJoined(j: Signal.Joined) {
        joinTimer?.cancel(); joinTimer = null
        retryTimer?.cancel(); retryTimer = null
        val wasReconnecting = connection == ConnectionState.RECONNECTING
        leg.markSignalingUp()
        joinedOnce = true
        attempt = 0
        setConnection(ConnectionState.CONNECTED)
        onConnect?.let { it.onResult(true, null, null); onConnect = null }
        if (wasReconnecting || j.resumed) leg.onSignalingRestored(hostHasCall = j.activeCallId != null && j.activeCallId == leg.callId)
    }

    private fun onRejected(r: Signal.JoinRejected) {
        joinTimer?.cancel(); joinTimer = null
        val code = when (r.reason) {
            ErrorCode.WRONG_ROOM -> ErrorCode.WRONG_ROOM
            ErrorCode.ROOM_FULL -> ErrorCode.ROOM_FULL
            else -> ErrorCode.INTERNAL
        }
        closeTransport(clean = true, reason = "rejected")
        userClosing = true // no retries after a refusal
        if (joinedOnce) {
            leg.shutdown(CallEndReason.NETWORK_LOST, "REJOIN_REFUSED", notifyRemote = false)
            setConnection(ConnectionState.FAILED, code)
        } else {
            setConnection(ConnectionState.FAILED, code)
            pendingConnectFail(code, "The Host refused the connection: $code")
        }
    }

    private fun handleClosed(clean: Boolean, reason: String) {
        joinTimer?.cancel(); joinTimer = null
        transport = null
        if (userClosing || hostClosing) return
        if (!joinedOnce) {
            val code = if (reason == "TIMEOUT") ErrorCode.TIMEOUT else ErrorCode.HOST_UNREACHABLE
            setConnection(ConnectionState.FAILED, code)
            pendingConnectFail(code, if (code == ErrorCode.TIMEOUT) "The Host did not answer" else "Could not reach the Host")
            return
        }
        // an accident: try to come back
        if (connection != ConnectionState.RECONNECTING) {
            leg.onSignalingLost()
            reconnectStartedAt = nowMs()
            attempt = 0
            setConnection(ConnectionState.RECONNECTING, reason)
            scheduleReconnect(firstDelay = true)
        } else {
            scheduleReconnect(firstDelay = false)
        }
    }

    // ---- reconnecting ------------------------------------------------------------------------------------------

    private fun scheduleReconnect(firstDelay: Boolean) {
        val elapsed = nowMs() - reconnectStartedAt
        val delay = config.reconnectBackoffMs.let { it[minOf(attempt, it.size - 1)] }
        if (elapsed + delay > config.reconnectBudgetMs) {
            giveUp()
            return
        }
        events.onConnectionState(ConnectionState.RECONNECTING, "WAITING", attempt + 1, estimateMaxAttempts(), delay)
        retryTimer = scheduler.postDelayed(delay) { attemptReconnect() }
    }

    private fun attemptReconnect() {
        retryTimer = null
        if (connection != ConnectionState.RECONNECTING || userClosing || hostClosing) return
        attempt++
        events.onConnectionState(ConnectionState.RECONNECTING, "TRYING", attempt, estimateMaxAttempts(), 0)
        openTransport()
    }

    private fun giveUp() {
        leg.shutdown(CallEndReason.NETWORK_LOST, "RECONNECT_FAILED", notifyRemote = false)
        setConnection(ConnectionState.FAILED, "RECONNECT_FAILED")
    }

    private fun estimateMaxAttempts(): Int {
        var total = 0L
        var n = 0
        while (true) {
            val d = config.reconnectBackoffMs.let { it[minOf(n, it.size - 1)] }
            if (total + d > config.reconnectBudgetMs) return maxOf(n, 1)
            total += d
            n++
            if (n > 1000) return n
        }
    }

    // ---- helpers -----------------------------------------------------------------------------------------------

    private fun setConnection(state: ConnectionState, detail: String? = null) {
        connection = state
        events.onConnectionState(state, detail)
    }

    private fun pendingConnectFail(code: String, message: String) {
        onConnect?.let { it.onResult(false, code, message); onConnect = null }
    }

    private fun closeTransport(clean: Boolean, reason: String) {
        val t = transport
        transport = null
        generation++ // anything still in flight from this transport is ignored
        try {
            t?.close(clean, reason)
        } catch (_: Exception) {
        }
    }

    private fun cancelTimers() {
        joinTimer?.cancel(); joinTimer = null
        retryTimer?.cancel(); retryTimer = null
    }
}
