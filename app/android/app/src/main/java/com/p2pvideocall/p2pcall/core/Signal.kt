package com.p2pvideocall.p2pcall.core

import org.json.JSONException
import org.json.JSONObject

/**
 * Messages exchanged over the local WebSocket between Host and Client (docs/SIGNALING_PROTOCOL.md).
 * Everything is a JSON text frame with a "type" field.
 */
sealed class Signal {
    data class Join(val roomId: String, val clientId: String, val name: String, val version: Int = PROTOCOL_VERSION) : Signal()
    data class Joined(val roomId: String, val hostName: String, val clientId: String, val resumed: Boolean, val activeCallId: String?) : Signal()
    data class JoinRejected(val reason: String) : Signal()
    data class CallRequest(val callId: String, val from: String) : Signal()
    data class CallAccepted(val callId: String) : Signal()
    data class CallRejected(val callId: String, val reason: String) : Signal()
    data class Offer(val callId: String, val sdp: String, val restart: Boolean) : Signal()
    data class Answer(val callId: String, val sdp: String) : Signal()
    data class Ice(val callId: String, val sdpMid: String?, val sdpMLineIndex: Int, val candidate: String) : Signal()
    data class CallEnd(val callId: String, val reason: String) : Signal()
    data class MediaState(val callId: String, val mic: Boolean, val camera: Boolean, val backgrounded: Boolean) : Signal()
    object HostClosing : Signal() {
        override fun toString() = "HostClosing"
    }
}

object SignalCodec {
    fun encode(s: Signal): String {
        val o = JSONObject()
        when (s) {
            is Signal.Join -> o.put("type", "join").put("roomId", s.roomId).put("clientId", s.clientId)
                .put("name", s.name).put("version", s.version)
            is Signal.Joined -> o.put("type", "joined").put("roomId", s.roomId).put("hostName", s.hostName)
                .put("clientId", s.clientId).put("resumed", s.resumed).put("activeCallId", s.activeCallId ?: JSONObject.NULL)
            is Signal.JoinRejected -> o.put("type", "join-rejected").put("reason", s.reason)
            is Signal.CallRequest -> o.put("type", "call-request").put("callId", s.callId).put("from", s.from)
            is Signal.CallAccepted -> o.put("type", "call-accepted").put("callId", s.callId)
            is Signal.CallRejected -> o.put("type", "call-rejected").put("callId", s.callId).put("reason", s.reason)
            is Signal.Offer -> o.put("type", "offer").put("callId", s.callId).put("sdp", s.sdp).put("restart", s.restart)
            is Signal.Answer -> o.put("type", "answer").put("callId", s.callId).put("sdp", s.sdp)
            is Signal.Ice -> o.put("type", "ice").put("callId", s.callId).put("sdpMid", s.sdpMid ?: JSONObject.NULL)
                .put("sdpMLineIndex", s.sdpMLineIndex).put("candidate", s.candidate)
            is Signal.CallEnd -> o.put("type", "call-end").put("callId", s.callId).put("reason", s.reason)
            is Signal.MediaState -> o.put("type", "media-state").put("callId", s.callId).put("mic", s.mic)
                .put("camera", s.camera).put("backgrounded", s.backgrounded)
            Signal.HostClosing -> o.put("type", "host-closing")
        }
        return o.toString()
    }

    /** Returns null for anything that is not a well-formed message of ours. A bad frame never throws. */
    fun decode(text: String): Signal? = try {
        val o = JSONObject(text)
        when (o.getString("type")) {
            "join" -> Signal.Join(o.getString("roomId"), o.getString("clientId"), o.optString("name", "Client"), o.optInt("version", 0))
            "joined" -> Signal.Joined(o.getString("roomId"), o.optString("hostName", "Host"), o.getString("clientId"),
                o.optBoolean("resumed", false), if (o.isNull("activeCallId")) null else o.optString("activeCallId"))
            "join-rejected" -> Signal.JoinRejected(o.optString("reason", "UNKNOWN"))
            "call-request" -> Signal.CallRequest(o.getString("callId"), o.optString("from", "Client"))
            "call-accepted" -> Signal.CallAccepted(o.getString("callId"))
            "call-rejected" -> Signal.CallRejected(o.getString("callId"), o.optString("reason", "REJECTED"))
            "offer" -> Signal.Offer(o.getString("callId"), o.getString("sdp"), o.optBoolean("restart", false))
            "answer" -> Signal.Answer(o.getString("callId"), o.getString("sdp"))
            "ice" -> Signal.Ice(o.getString("callId"), if (o.isNull("sdpMid")) null else o.optString("sdpMid"),
                o.optInt("sdpMLineIndex", 0), o.getString("candidate"))
            "call-end" -> Signal.CallEnd(o.getString("callId"), o.optString("reason", "REMOTE_HANGUP"))
            "media-state" -> Signal.MediaState(o.getString("callId"), o.optBoolean("mic", true),
                o.optBoolean("camera", true), o.optBoolean("backgrounded", false))
            "host-closing" -> Signal.HostClosing
            else -> null
        }
    } catch (_: JSONException) {
        null
    }
}
