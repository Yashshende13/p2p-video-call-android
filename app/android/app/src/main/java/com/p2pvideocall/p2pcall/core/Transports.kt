package com.p2pvideocall.p2pcall.core

/** Host side of the signaling socket. One connection id per socket. */
interface HostTransport {
    interface Listener {
        fun onConnected(connId: Int)
        fun onMessage(connId: Int, signal: Signal)
        /** [clean] is true when the Client closed the socket on purpose (close code 1000). */
        fun onDisconnected(connId: Int, clean: Boolean)
    }

    var listener: Listener?

    /** Starts listening. Port 0 picks a free port. Returns the port in use. Throws P2PException(PORT_IN_USE). */
    fun start(port: Int): Int
    fun send(connId: Int, signal: Signal): Boolean
    /** [reason] is a short text for the Client. [clean] closes with code 1000, otherwise 1001. */
    fun close(connId: Int, clean: Boolean, reason: String)
    fun stop()
}

/** Client side of the signaling socket. A new instance is made for each connection attempt. */
interface ClientTransport {
    interface Listener {
        fun onOpen()
        fun onMessage(signal: Signal)
        fun onClosed(clean: Boolean, reason: String)
    }

    var listener: Listener?
    fun connect(ip: String, port: Int)
    fun send(signal: Signal): Boolean
    fun close(clean: Boolean, reason: String)
}
