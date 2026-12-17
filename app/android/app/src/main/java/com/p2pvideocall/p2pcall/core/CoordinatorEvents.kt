package com.p2pvideocall.p2pcall.core

/** What the native module forwards to JavaScript. Called on the scheduler thread. */
interface CoordinatorEvents {
    fun onConnectionState(state: ConnectionState, detail: String? = null, attempt: Int = 0, maxAttempts: Int = 0, nextRetryMs: Long = 0)
    /** Host side: the Client socket came or went. */
    fun onPeerState(connected: Boolean, name: String?, resumed: Boolean)
    fun onIncomingCall(callId: String, from: String)
    fun onCallState(state: CallState, callId: String?, reason: CallEndReason? = null, detail: String? = null)
    fun onMediaState(local: MediaInfo, remote: RemoteMedia)
    fun onError(code: String, message: String)
}
