package com.p2pvideocall.p2pcall

import com.p2pvideocall.p2pcall.core.Signal
import com.p2pvideocall.p2pcall.core.SignalCodec
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SignalCodecTest {
    private fun roundTrip(s: Signal) = assertEquals(s, SignalCodec.decode(SignalCodec.encode(s)))

    @Test fun everyMessageSurvivesEncodeDecode() {
        roundTrip(Signal.Join("ABC234", "client-1", "Pixel \"6\"", 1))
        roundTrip(Signal.Joined("ABC234", "Host", "client-1", resumed = true, activeCallId = "call-9"))
        roundTrip(Signal.Joined("ABC234", "Host", "client-1", resumed = false, activeCallId = null))
        roundTrip(Signal.JoinRejected("WRONG_ROOM"))
        roundTrip(Signal.CallRequest("c1", "Pixel"))
        roundTrip(Signal.CallAccepted("c1"))
        roundTrip(Signal.CallRejected("c1", "BUSY"))
        roundTrip(Signal.Offer("c1", "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n", restart = true))
        roundTrip(Signal.Answer("c1", "v=0\r\n"))
        roundTrip(Signal.Ice("c1", "0", 0, "candidate:1 1 udp 2122260223 192.168.1.5 50000 typ host"))
        roundTrip(Signal.Ice("c1", null, 1, "candidate:2"))
        roundTrip(Signal.CallEnd("c1", "LOCAL_HANGUP"))
        roundTrip(Signal.MediaState("c1", mic = false, camera = true, backgrounded = true))
        roundTrip(Signal.HostClosing)
    }

    @Test fun badInputIsIgnoredNotThrown() {
        assertNull(SignalCodec.decode("not json"))
        assertNull(SignalCodec.decode("{}"))
        assertNull(SignalCodec.decode("""{"type":"unknown"}"""))
        assertNull(SignalCodec.decode("""{"type":"join"}""")) // missing fields
        assertNull(SignalCodec.decode(""))
    }
}
