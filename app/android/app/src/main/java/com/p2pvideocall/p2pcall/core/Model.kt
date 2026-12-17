package com.p2pvideocall.p2pcall.core

/** Values here are mirrored one to one in docs/NATIVE_API.md and app/src/native/types.ts. */

enum class ConnectionState(val wire: String) {
    IDLE("idle"), CONNECTING("connecting"), CONNECTED("connected"),
    RECONNECTING("reconnecting"), DISCONNECTED("disconnected"), FAILED("failed")
}

enum class CallState(val wire: String) {
    IDLE("idle"), OUTGOING_RINGING("outgoing_ringing"), INCOMING_RINGING("incoming_ringing"),
    CONNECTING("connecting"), ACTIVE("active"), RECONNECTING("reconnecting"), ENDED("ended")
}

enum class CallEndReason {
    LOCAL_HANGUP, REMOTE_HANGUP, REJECTED, NETWORK_LOST, PEER_LEFT, HOST_STOPPED, PERMISSION_DENIED, ERROR
}

enum class Facing(val wire: String) { FRONT("front"), BACK("back") }

enum class IceState { NEW, CHECKING, CONNECTED, DISCONNECTED, FAILED, CLOSED }

/** Error codes that reach JavaScript (promise rejections and onError). */
object ErrorCode {
    const val PERMISSION_DENIED = "PERMISSION_DENIED"
    const val NOT_CONNECTED = "NOT_CONNECTED"
    const val WRONG_ROOM = "WRONG_ROOM"
    const val ROOM_FULL = "ROOM_FULL"
    const val HOST_UNREACHABLE = "HOST_UNREACHABLE"
    const val TIMEOUT = "TIMEOUT"
    const val ALREADY_RUNNING = "ALREADY_RUNNING"
    const val PORT_IN_USE = "PORT_IN_USE"
    const val NO_CALL = "NO_CALL"
    const val BUSY = "BUSY"
    const val BAD_STATE = "BAD_STATE"
    const val INTERNAL = "INTERNAL"
}

class P2PException(val code: String, message: String) : Exception(message)

data class LocalAddress(val ip: String, val iface: String)

data class ServerInfo(val roomId: String, val port: Int, val hostName: String, val addresses: List<LocalAddress>)

data class MediaInfo(val mic: Boolean, val camera: Boolean, val facing: Facing)

data class RemoteMedia(val mic: Boolean, val camera: Boolean, val backgrounded: Boolean)

/** All timings in one place so tests can run with short values. */
data class Config(
    val joinTimeoutMs: Long = 8_000,
    val ringTimeoutMs: Long = 45_000,
    /** Host keeps a Client that dropped without saying goodbye for this long, so it can come back to the same session. */
    val graceMs: Long = 30_000,
    /** ICE "disconnected" is often a short blip. Wait this long before restarting ICE. */
    val iceDisconnectWaitMs: Long = 5_000,
    /** Pause between ICE restart attempts. */
    val iceRestartIntervalMs: Long = 8_000,
    /** Give up on a call that has not recovered this long after the first sign of trouble. */
    val callRecoveryMs: Long = 30_000,
    val reconnectBackoffMs: List<Long> = listOf(1_000, 2_000, 4_000, 8_000, 10_000),
    /** Total time the Client keeps trying to get back after an unexpected disconnect. */
    val reconnectBudgetMs: Long = 60_000,
    val connectionLostTimeoutSec: Int = 10
)

const val PROTOCOL_VERSION = 1
const val SERVICE_TYPE = "_p2pcall._tcp."
const val DEFAULT_PORT = 8765
