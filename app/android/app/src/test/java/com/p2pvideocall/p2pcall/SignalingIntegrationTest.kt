package com.p2pvideocall.p2pcall

import com.p2pvideocall.p2pcall.core.CallState
import com.p2pvideocall.p2pcall.core.ClientCoordinator
import com.p2pvideocall.p2pcall.core.ClientTransport
import com.p2pvideocall.p2pcall.core.Config
import com.p2pvideocall.p2pcall.core.ConnectionState
import com.p2pvideocall.p2pcall.core.ErrorCode
import com.p2pvideocall.p2pcall.core.HostCoordinator
import com.p2pvideocall.p2pcall.core.IceState
import com.p2pvideocall.p2pcall.core.P2PException
import com.p2pvideocall.p2pcall.core.SerialScheduler
import com.p2pvideocall.p2pcall.net.WsClientTransport
import com.p2pvideocall.p2pcall.net.WsHostTransport
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * Real WebSocket server and client on localhost, fake WebRTC engines. This is the Host/Client protocol end to end:
 * join, call, offer/answer/ICE relay, end, reconnect and clean-up. Timings are short so the suite runs in seconds.
 */
class SignalingIntegrationTest {
    private val config = Config(
        joinTimeoutMs = 1_500, ringTimeoutMs = 2_000, graceMs = 700, iceDisconnectWaitMs = 150, iceRestartIntervalMs = 300,
        callRecoveryMs = 1_200, reconnectBackoffMs = listOf(80, 120, 160), reconnectBudgetMs = 1_500, connectionLostTimeoutSec = 5
    )

    private lateinit var hostScheduler: SerialScheduler
    private lateinit var clientScheduler: SerialScheduler
    private lateinit var hostTransport: WsHostTransport
    private val hostEngine = FakeEngine("host")
    private val clientEngine = FakeEngine("client")
    private val hostEvents = RecordingEvents()
    private val clientEvents = RecordingEvents()
    private lateinit var host: HostCoordinator
    private lateinit var client: ClientCoordinator
    private var port = 0
    private var room = ""
    private val transports = ArrayList<WsClientTransport>()
    @Volatile private var blockNewConnections = false

    @Before fun setUp() {
        hostScheduler = SerialScheduler("test-host")
        clientScheduler = SerialScheduler("test-client")
        hostTransport = WsHostTransport(config.connectionLostTimeoutSec)
        host = HostCoordinator(hostTransport, hostEngine, hostScheduler, config, hostEvents, "Host Phone") { "ROOM42" }
        port = host.start(0)
        room = host.currentRoomId!!
        client = newClient(clientEngine, clientEvents, "client-id-1", "Client Phone")
    }

    private fun newClient(engine: FakeEngine, events: RecordingEvents, id: String, name: String) = ClientCoordinator(
        transportFactory = {
            if (blockNewConnections) throw IllegalStateException("network down")
            WsClientTransport(config.connectionLostTimeoutSec).also { transports.add(it) }
        },
        engine = engine, scheduler = clientScheduler, config = config, events = events, clientName = name, clientId = id
    )

    @After fun tearDown() {
        client.shutdownNow()
        host.stopNow()
        hostScheduler.shutdown()
        clientScheduler.shutdown()
    }

    /** Runs connect on the client scheduler and waits for the callback. */
    private fun connect(c: ClientCoordinator = client, roomId: String = room, thePort: Int = port): Pair<Boolean, String?> {
        val result = AtomicReference<Pair<Boolean, String?>>()
        val latch = CountDownLatch(1)
        clientScheduler.post {
            c.connect("127.0.0.1", thePort, roomId) { ok, code, _ -> result.set(ok to code); latch.countDown() }
        }
        assertTrue("connect callback", latch.await(6, TimeUnit.SECONDS))
        return result.get()
    }

    private fun <T> onClient(block: () -> T): T {
        val ref = AtomicReference<Any?>()
        val latch = CountDownLatch(1)
        clientScheduler.post {
            try { ref.set(block()) } catch (e: Throwable) { ref.set(e) } finally { latch.countDown() }
        }
        assertTrue(latch.await(5, TimeUnit.SECONDS))
        val v = ref.get()
        if (v is Throwable) throw v
        @Suppress("UNCHECKED_CAST") return v as T
    }

    private fun onHost(block: () -> Unit) {
        val latch = CountDownLatch(1)
        hostScheduler.post { try { block() } finally { latch.countDown() } }
        assertTrue(latch.await(5, TimeUnit.SECONDS))
    }

    private fun startCall(): String {
        val mark = hostEvents.mark() // wait for THIS call's ring, not an earlier one
        val id = onClient { client.startCall(true) }
        assertTrue(hostEvents.await("call:INCOMING_RINGING", mark))
        return id
    }

    private fun establishCall() {
        startCall()
        onHost { host.leg.accept(true) }
        assertTrue("host sees an offer", awaitCondition { hostEngine.remoteOffers.isNotEmpty() })
        assertTrue("client sees an answer", awaitCondition { clientEngine.remoteAnswers.isNotEmpty() })
        hostEngine.ice(IceState.CONNECTED)
        clientEngine.ice(IceState.CONNECTED)
        assertTrue(hostEvents.await("call:ACTIVE"))
        assertTrue(clientEvents.await("call:ACTIVE"))
    }

    // ---- joining -----------------------------------------------------------------------------------------------

    @Test fun clientJoinsTheRoom() {
        assertEquals(true to null, connect())
        assertTrue(clientEvents.has("conn:CONNECTED"))
        assertTrue(hostEvents.await("peer:true"))
        assertEquals("Client Phone", host.peerName)
    }

    @Test fun wrongRoomIsRefused() {
        val (ok, code) = connect(roomId = "WRONG1")
        assertFalse(ok)
        assertEquals(ErrorCode.WRONG_ROOM, code)
        assertFalse(host.peerConnected)
    }

    @Test fun aSecondClientGetsRoomFull() {
        assertTrue(connect().first)
        val other = newClient(FakeEngine("other"), RecordingEvents(), "client-id-2", "Other")
        val (ok, code) = connect(other)
        assertFalse(ok)
        assertEquals(ErrorCode.ROOM_FULL, code)
        assertTrue("the first client is still there", host.peerConnected)
        other.shutdownNow()
    }

    @Test fun unreachableHostFailsCleanly() {
        val (ok, code) = connect(thePort = 1) // nothing listens on port 1
        assertFalse(ok)
        assertTrue(code == ErrorCode.HOST_UNREACHABLE || code == ErrorCode.TIMEOUT)
        assertTrue(clientEvents.await("conn:FAILED"))
    }

    @Test fun startingTheServerTwiceOrOnATakenPortIsReported() {
        try { host.start(0); fail("second start") } catch (e: P2PException) { assertEquals(ErrorCode.ALREADY_RUNNING, e.code) }
        val second = HostCoordinator(WsHostTransport(), FakeEngine("x"), hostScheduler, config, RecordingEvents(), "H") { "X" }
        try { second.start(port); fail("port taken") } catch (e: P2PException) { assertEquals(ErrorCode.PORT_IN_USE, e.code) }
    }

    // ---- calls -------------------------------------------------------------------------------------------------

    @Test fun callCannotStartBeforeConnecting() {
        try { onClient { client.startCall(true) }; fail("should not start") } catch (e: P2PException) {
            assertEquals(ErrorCode.NOT_CONNECTED, e.code)
        }
    }

    @Test fun fullCallFlowAndHangUpByClient() {
        assertTrue(connect().first)
        establishCall()
        assertTrue("offerer/answerer roles", clientEngine.lastPrepare.startsWith("offerer=true"))
        assertTrue(hostEngine.lastPrepare.startsWith("offerer=false"))
        assertEquals("one offer, not a restart", listOf(false), clientEngine.offersCreated.toList())
        assertTrue("ICE candidates cross in both directions", awaitCondition { hostEngine.remoteIce.isNotEmpty() && clientEngine.remoteIce.isNotEmpty() })
        assertTrue(hostEngine.remoteOffers[0].startsWith("OFFER-client"))
        assertTrue(clientEngine.remoteAnswers[0].startsWith("ANSWER-host"))

        onClient { client.leg.hangUp() }
        assertTrue(clientEvents.await("call:ENDED:LOCAL_HANGUP"))
        assertTrue(hostEvents.await("call:ENDED:REMOTE_HANGUP"))
        assertTrue(clientEvents.await("call:IDLE", from = clientEvents.log.indexOf("call:ENDED:LOCAL_HANGUP")))
        assertTrue(awaitCondition { hostEngine.released.get() == 1 && clientEngine.released.get() == 1 })
    }

    @Test fun hostCanEndTheCall() {
        assertTrue(connect().first)
        establishCall()
        onHost { host.leg.hangUp() }
        assertTrue(hostEvents.await("call:ENDED:LOCAL_HANGUP"))
        assertTrue(clientEvents.await("call:ENDED:REMOTE_HANGUP"))
        assertTrue(awaitCondition { hostEngine.released.get() == 1 && clientEngine.released.get() == 1 })
    }

    @Test fun hostRejectsTheCall() {
        assertTrue(connect().first)
        startCall()
        onHost { host.leg.reject("REJECTED") }
        assertTrue(clientEvents.await("call:ENDED:REJECTED"))
        assertTrue(hostEvents.await("call:ENDED:REJECTED"))
        assertEquals("no media was ever started", 0, clientEngine.prepared.get() + hostEngine.prepared.get())
        // and the line is free for the next call
        startCall()
    }

    @Test fun unansweredCallStopsRinging() {
        assertTrue(connect().first)
        startCall()
        assertTrue(clientEvents.await("call:ENDED:REJECTED", timeoutMs = 4_000)) // ring timeout 2 s
        assertTrue(hostEvents.await("call:ENDED:REMOTE_HANGUP", timeoutMs = 2_000) || hostEvents.has("call:ENDED:REJECTED"))
    }

    @Test fun clientCancelsWhileRinging() {
        assertTrue(connect().first)
        startCall()
        onClient { client.leg.hangUp() }
        assertTrue(hostEvents.await("call:ENDED:REMOTE_HANGUP"))
        assertTrue(clientEvents.await("call:ENDED:LOCAL_HANGUP"))
    }

    @Test fun acceptWithoutCameraPermissionIsAudioOnly() {
        assertTrue(connect().first)
        startCall()
        onHost { host.leg.accept(cameraPermitted = false) }
        assertTrue(hostEngine.lastPrepare, hostEngine.lastPrepare.contains("video=false"))
    }

    @Test fun micAndCameraChangesReachTheOtherSide() {
        assertTrue(connect().first)
        establishCall()
        onClient { client.leg.setMic(false); client.leg.setCamera(false) }
        assertTrue(awaitCondition { hostEvents.media.any { !it.second.mic && !it.second.camera } })
        assertEquals(listOf(false), clientEngine.micChanges.toList())
        assertEquals(listOf(false), clientEngine.cameraChanges.toList())
    }

    @Test fun backgroundPausesVideoAndTellsTheOtherSide() {
        assertTrue(connect().first)
        establishCall()
        onClient { client.leg.setBackgrounded(true) }
        assertTrue(awaitCondition { hostEvents.media.any { it.second.backgrounded } })
        assertEquals(listOf(true), clientEngine.pauseChanges.toList())
        onClient { client.leg.setBackgrounded(false) }
        assertTrue(awaitCondition { hostEvents.media.last().second.backgrounded.not() })
        assertEquals(listOf(true, false), clientEngine.pauseChanges.toList())
    }

    @Test fun engineThatCannotStartEndsTheCallWithAnError() {
        assertTrue(connect().first)
        startCall()
        hostEngine.failPrepare = true
        try { onHost { host.leg.accept(true) } } catch (_: Throwable) { }
        assertTrue(clientEvents.await("call:ENDED:REJECTED") || clientEvents.has("call:ENDED:ERROR"))
        assertTrue(hostEvents.await("call:ENDED:ERROR"))
    }

    // ---- network trouble ---------------------------------------------------------------------------------------

    @Test fun clientReconnectsAfterTheSocketDropsAndHostResumesTheSession() {
        assertTrue(connect().first)
        assertTrue(hostEvents.await("peer:true"))
        val hostMark = hostEvents.mark(); val clientMark = clientEvents.mark()
        transports.last().dropForTest()
        assertTrue(clientEvents.await("conn:RECONNECTING", clientMark))
        assertTrue(clientEvents.await("conn:CONNECTED", clientMark + 1))
        assertTrue(hostEvents.await("peer:false", hostMark))
        assertTrue("host recognises the same client", hostEvents.await("peer:true:resumed", hostMark))
    }

    @Test fun callSurvivesASocketDropAndIceRestartsOnTheNewSocket() {
        assertTrue(connect().first)
        establishCall()
        val clientMark = clientEvents.mark()
        transports.last().dropForTest()
        assertTrue(clientEvents.await("conn:RECONNECTING", clientMark))
        // media path also notices
        hostEngine.ice(IceState.DISCONNECTED); clientEngine.ice(IceState.DISCONNECTED)
        assertTrue(clientEvents.await("call:RECONNECTING", clientMark))
        assertTrue(clientEvents.await("conn:CONNECTED", clientMark + 1))
        assertTrue("the Client (offerer) restarts ICE", awaitCondition { clientEngine.offersCreated.contains(true) })
        assertTrue("the Host answers the restart", awaitCondition { hostEngine.remoteOffers.size >= 2 })
        hostEngine.ice(IceState.CONNECTED); clientEngine.ice(IceState.CONNECTED)
        assertTrue(clientEvents.await("call:ACTIVE", clientEvents.log.lastIndexOf("call:RECONNECTING")))
        assertEquals("call was never ended", 0, clientEngine.released.get())
    }

    @Test fun shortIceBlipHealsWithoutRestart() {
        assertTrue(connect().first)
        establishCall()
        clientEngine.ice(IceState.DISCONNECTED)
        assertTrue(clientEvents.await("call:RECONNECTING"))
        clientEngine.ice(IceState.CONNECTED) // before iceDisconnectWaitMs (150 ms) is up
        Thread.sleep(400)
        assertFalse("no restart needed", clientEngine.offersCreated.contains(true))
        assertTrue(clientEvents.log.last() == "call:ACTIVE" || clientEvents.log.takeLast(3).contains("call:ACTIVE"))
    }

    @Test fun callEndsWhenNetworkDoesNotComeBack() {
        assertTrue(connect().first)
        establishCall()
        blockNewConnections = true
        transports.last().dropForTest()
        hostEngine.ice(IceState.DISCONNECTED); clientEngine.ice(IceState.DISCONNECTED)
        assertTrue(clientEvents.await("call:ENDED:NETWORK_LOST", timeoutMs = 6_000))
        assertTrue("client gives up reconnecting", clientEvents.await("conn:FAILED", timeoutMs = 6_000))
        assertTrue("host forgets the client after the grace period", hostEvents.await("call:ENDED:PEER_LEFT", timeoutMs = 4_000)
            || hostEvents.has("call:ENDED:NETWORK_LOST"))
        assertTrue(awaitCondition { hostEngine.released.get() == 1 && clientEngine.released.get() == 1 })
    }

    @Test fun iceFailingBeforeAnyConnectionEndsTheCall() {
        assertTrue(connect().first)
        startCall()
        onHost { host.leg.accept(true) }
        assertTrue(awaitCondition { clientEngine.remoteAnswers.isNotEmpty() })
        clientEngine.ice(IceState.FAILED) // phones cannot reach each other (client isolation, other subnet)
        assertTrue(clientEvents.await("call:ENDED:NETWORK_LOST"))
        assertTrue(hostEvents.await("call:ENDED:NETWORK_LOST"))
        assertTrue(clientEvents.has("call:ENDED:detail:NO_ROUTE"))
    }

    @Test fun hostStoppingEndsTheCallAndTellsTheClientNotToReconnect() {
        assertTrue(connect().first)
        establishCall()
        val mark = clientEvents.mark()
        onHost { host.stopNow() }
        assertTrue(clientEvents.await("call:ENDED:HOST_STOPPED", mark))
        assertTrue(clientEvents.await("conn:DISCONNECTED:HOST_STOPPED", mark))
        Thread.sleep(500)
        assertFalse("no reconnect attempts after a deliberate stop", clientEvents.has("conn:RECONNECTING", mark))
        assertFalse(host.isRunning)
    }

    @Test fun leavingTheRoomCleanlyFreesItForAnotherClient() {
        assertTrue(connect().first)
        onClient { client.disconnect() }
        assertTrue(hostEvents.await("peer:false"))
        val other = newClient(FakeEngine("other"), RecordingEvents(), "client-id-2", "Other")
        assertEquals(true to null, connect(other))
        other.shutdownNow()
    }

    @Test fun staleClientDoesNotBlockTheRoomForever() {
        assertTrue(connect().first)
        blockNewConnections = true
        transports.last().dropForTest()
        assertTrue(hostEvents.await("peer:false"))
        Thread.sleep(config.graceMs + 400) // grace period over
        blockNewConnections = false
        val other = newClient(FakeEngine("other"), RecordingEvents(), "client-id-2", "Other")
        assertEquals("a new client can join once the grace period ended", true to null, connect(other))
        other.shutdownNow()
    }

    @Test fun noResourcesAreLeftAfterManyCalls() {
        assertTrue(connect().first)
        repeat(3) { round ->
            val mark = hostEvents.mark()
            startCall()
            onHost { host.leg.accept(true) }
            assertTrue(awaitCondition { clientEngine.remoteAnswers.size > round })
            hostEngine.ice(IceState.CONNECTED); clientEngine.ice(IceState.CONNECTED)
            assertTrue(hostEvents.await("call:ACTIVE", mark))
            onClient { client.leg.hangUp() }
            assertTrue(hostEvents.await("call:IDLE", mark))
        }
        assertTrue(awaitCondition { hostEngine.released.get() == 3 && clientEngine.released.get() == 3 })
        assertEquals(hostEngine.prepared.get(), hostEngine.released.get())
        assertEquals(clientEngine.prepared.get(), clientEngine.released.get())
    }

    @Test fun iceCandidatesFlowOnANewSessionAfterAnEarlierOneDied() {
        // regression: after a Client vanished (grace period over), a NEW Client's call must still relay ICE candidates both ways
        assertTrue(connect().first)
        establishCall()
        blockNewConnections = true
        transports.last().dropForTest()
        assertTrue(hostEvents.await("call:ENDED:PEER_LEFT", timeoutMs = 4_000))
        assertTrue(clientEvents.await("conn:FAILED", timeoutMs = 6_000))
        blockNewConnections = false
        hostEngine.remoteIce.clear(); clientEngine.remoteIce.clear()
        val freshEngine = FakeEngine("fresh")
        val fresh = newClient(freshEngine, RecordingEvents(), "client-id-2", "Fresh")
        assertEquals(true to null, connect(fresh))
        val mark = hostEvents.mark()
        onFresh(fresh) { fresh.startCall(true) }
        assertTrue(hostEvents.await("call:INCOMING_RINGING", mark))
        onHost { host.leg.accept(true) }
        assertTrue("the Host's candidates reach the new Client", awaitCondition { freshEngine.remoteIce.isNotEmpty() })
        assertTrue("the new Client's candidates reach the Host", awaitCondition { hostEngine.remoteIce.isNotEmpty() })
        fresh.shutdownNow()
    }

    private fun <T> onFresh(c: ClientCoordinator, block: () -> T): T = onClient(block)
}
