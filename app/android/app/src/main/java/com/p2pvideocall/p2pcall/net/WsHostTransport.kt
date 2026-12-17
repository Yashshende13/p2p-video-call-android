package com.p2pvideocall.p2pcall.net

import com.p2pvideocall.p2pcall.core.ErrorCode
import com.p2pvideocall.p2pcall.core.HostTransport
import com.p2pvideocall.p2pcall.core.P2PException
import com.p2pvideocall.p2pcall.core.Signal
import com.p2pvideocall.p2pcall.core.SignalCodec
import org.java_websocket.WebSocket
import org.java_websocket.framing.CloseFrame
import org.java_websocket.handshake.ClientHandshake
import org.java_websocket.server.WebSocketServer
import java.net.BindException
import java.net.InetSocketAddress
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * The local signaling server: a WebSocket server inside the Host app (no external server).
 * Java-WebSocket calls us on its own threads, so [HostCoordinator] re-posts everything to its scheduler.
 */
class WsHostTransport(private val connectionLostTimeoutSec: Int = 10) : HostTransport {
    override var listener: HostTransport.Listener? = null

    private var server: WebSocketServer? = null
    private val byId = ConcurrentHashMap<Int, WebSocket>()
    private val idOf = ConcurrentHashMap<WebSocket, Int>()
    private val nextId = AtomicInteger(1)

    override fun start(port: Int): Int {
        if (server != null) throw P2PException(ErrorCode.ALREADY_RUNNING, "The server is already running")
        val started = CountDownLatch(1)
        val failure = java.util.concurrent.atomic.AtomicReference<Exception?>(null)

        val s = object : WebSocketServer(InetSocketAddress(port)) {
            override fun onStart() {
                started.countDown()
            }

            override fun onOpen(conn: WebSocket, handshake: ClientHandshake) {
                val id = nextId.getAndIncrement()
                byId[id] = conn
                idOf[conn] = id
                listener?.onConnected(id)
            }

            override fun onClose(conn: WebSocket, code: Int, reason: String?, remote: Boolean) {
                val id = idOf.remove(conn) ?: return
                byId.remove(id)
                listener?.onDisconnected(id, clean = code == CloseFrame.NORMAL)
            }

            override fun onMessage(conn: WebSocket, message: String) {
                val id = idOf[conn] ?: return
                val signal = SignalCodec.decode(message) ?: return // a frame that is not ours is ignored
                listener?.onMessage(id, signal)
            }

            override fun onError(conn: WebSocket?, ex: Exception) {
                if (conn == null) { // the server itself failed (for example: the port is taken)
                    failure.set(ex)
                    started.countDown()
                }
            }
        }
        s.isReuseAddr = true
        s.isTcpNoDelay = true
        s.connectionLostTimeout = connectionLostTimeoutSec
        s.start()
        if (!started.await(5, TimeUnit.SECONDS)) {
            runCatching { s.stop(0) }
            throw P2PException(ErrorCode.INTERNAL, "The server did not start in time")
        }
        failure.get()?.let { ex ->
            runCatching { s.stop(0) }
            if (ex is BindException) throw P2PException(ErrorCode.PORT_IN_USE, "Port $port is already used by another app")
            throw P2PException(ErrorCode.INTERNAL, ex.message ?: "The server could not start")
        }
        server = s
        return s.port
    }

    override fun send(connId: Int, signal: Signal): Boolean {
        val c = byId[connId] ?: return false
        return try {
            if (!c.isOpen) false else {
                c.send(SignalCodec.encode(signal))
                true
            }
        } catch (_: Exception) {
            false
        }
    }

    override fun close(connId: Int, clean: Boolean, reason: String) {
        val c = byId[connId] ?: return
        runCatching { c.close(if (clean) CloseFrame.NORMAL else CloseFrame.GOING_AWAY, reason) }
    }

    override fun stop() {
        val s = server ?: return
        server = null
        byId.clear()
        idOf.clear()
        runCatching { s.stop(500) }
    }

    /** Test helper: cut the socket without a close handshake (what a lost Wi-Fi looks like). */
    internal fun dropAllForTest() {
        byId.values.forEach { runCatching { it.closeConnection(CloseFrame.ABNORMAL_CLOSE, "test-drop") } }
    }
}
