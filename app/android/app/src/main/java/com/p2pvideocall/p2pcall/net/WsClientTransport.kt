package com.p2pvideocall.p2pcall.net

import com.p2pvideocall.p2pcall.core.ClientTransport
import com.p2pvideocall.p2pcall.core.Signal
import com.p2pvideocall.p2pcall.core.SignalCodec
import org.java_websocket.client.WebSocketClient
import org.java_websocket.framing.CloseFrame
import org.java_websocket.handshake.ServerHandshake
import java.net.URI

/** One connection attempt to the Host's WebSocket server. Single use: a retry makes a new instance. */
class WsClientTransport(private val connectionLostTimeoutSec: Int = 10) : ClientTransport {
    override var listener: ClientTransport.Listener? = null
    private var client: WebSocketClient? = null

    override fun connect(ip: String, port: Int) {
        val c = object : WebSocketClient(URI("ws://$ip:$port")) {
            override fun onOpen(handshake: ServerHandshake?) {
                listener?.onOpen()
            }

            override fun onMessage(message: String) {
                SignalCodec.decode(message)?.let { listener?.onMessage(it) }
            }

            override fun onClose(code: Int, reason: String?, remote: Boolean) {
                listener?.onClosed(clean = code == CloseFrame.NORMAL, reason = reason ?: "")
            }

            override fun onError(ex: Exception?) {
                // always followed by onClose, which carries the result
            }
        }
        c.connectionLostTimeout = connectionLostTimeoutSec
        c.isTcpNoDelay = true
        client = c
        c.connect()
    }

    override fun send(signal: Signal): Boolean {
        val c = client ?: return false
        return try {
            if (!c.isOpen) false else {
                c.send(SignalCodec.encode(signal))
                true
            }
        } catch (_: Exception) {
            false
        }
    }

    override fun close(clean: Boolean, reason: String) {
        val c = client ?: return
        client = null
        runCatching { c.close(if (clean) CloseFrame.NORMAL else CloseFrame.GOING_AWAY, reason) }
    }

    /** Test helper: cut the socket without a close handshake. */
    internal fun dropForTest() {
        client?.closeConnection(CloseFrame.ABNORMAL_CLOSE, "test-drop")
    }
}
