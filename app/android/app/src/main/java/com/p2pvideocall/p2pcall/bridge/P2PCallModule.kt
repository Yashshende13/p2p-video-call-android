package com.p2pvideocall.p2pcall.bridge

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.p2pvideocall.p2pcall.audio.CallAudioManager
import com.p2pvideocall.p2pcall.core.CallEndReason
import com.p2pvideocall.p2pcall.core.CallLeg
import com.p2pvideocall.p2pcall.core.CallState
import com.p2pvideocall.p2pcall.core.ClientCoordinator
import com.p2pvideocall.p2pcall.core.Config
import com.p2pvideocall.p2pcall.core.ConnectionState
import com.p2pvideocall.p2pcall.core.CoordinatorEvents
import com.p2pvideocall.p2pcall.core.DEFAULT_PORT
import com.p2pvideocall.p2pcall.core.ErrorCode
import com.p2pvideocall.p2pcall.core.HostCoordinator
import com.p2pvideocall.p2pcall.core.LocalAddress
import com.p2pvideocall.p2pcall.core.MediaInfo
import com.p2pvideocall.p2pcall.core.P2PException
import com.p2pvideocall.p2pcall.core.RemoteMedia
import com.p2pvideocall.p2pcall.core.SerialScheduler
import com.p2pvideocall.p2pcall.core.ServerInfo
import com.p2pvideocall.p2pcall.discovery.FoundHost
import com.p2pvideocall.p2pcall.discovery.NsdDiscovery
import com.p2pvideocall.p2pcall.net.NetworkMonitor
import com.p2pvideocall.p2pcall.net.NetworkUtils
import com.p2pvideocall.p2pcall.net.RoomIds
import com.p2pvideocall.p2pcall.net.WsClientTransport
import com.p2pvideocall.p2pcall.net.WsHostTransport
import com.p2pvideocall.p2pcall.rtc.RtcCounters
import com.p2pvideocall.p2pcall.rtc.RtcRuntime
import com.p2pvideocall.p2pcall.rtc.WebRtcEngine
import com.p2pvideocall.p2pcall.service.CallForegroundService
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * The bridge between React Native and the Kotlin call code (docs/NATIVE_API.md is the contract).
 * It owns the coordinators and the Android services, forwards events to JavaScript, and turns the app's lifecycle
 * (background, foreground, destroy) into calls on the state machines.
 *
 * Threading: promise-returning methods return at once. State changes run on the single [scheduler] thread. The blocking
 * start of the server runs on a separate IO thread.
 */
class P2PCallModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), LifecycleEventListener {

    private enum class Role(val wire: String) { NONE("none"), HOST("host"), CLIENT("client") }

    override fun getName() = "P2PCall"

    private val config = Config()
    private val scheduler = SerialScheduler()
    private val io = Executors.newSingleThreadExecutor { r -> Thread(r, "p2pcall-io").apply { isDaemon = true } }
    private val engine by lazy { WebRtcEngine(reactContext) }
    private val audio = CallAudioManager(reactContext) { began, reason -> onAudioInterruption(began, reason) }
    private val nsd = NsdDiscovery(reactContext, onFound = ::onHostFound, onLost = ::onHostLost)
    private val network = NetworkMonitor(reactContext) { online, addresses, changed -> onNetwork(online, addresses, changed) }
    private val jsListeners = AtomicInteger(0)

    // Guarded by `this`
    private var role = Role.NONE
    private var host: HostCoordinator? = null
    private var client: ClientCoordinator? = null
    private var server: ServerInfo? = null

    // Mirrors of state, written on the scheduler thread, read anywhere
    @Volatile private var connectionState = ConnectionState.IDLE
    @Volatile private var callState = CallState.IDLE
    @Volatile private var callId: String? = null
    @Volatile private var peerName: String? = null
    private var micBeforeInterruption: Boolean? = null
    @Volatile private var destroyed = false

    init {
        reactContext.addLifecycleEventListener(this)
    }

    // ---- events to JavaScript ----------------------------------------------------------------------------------

    private val events = object : CoordinatorEvents {
        override fun onConnectionState(state: ConnectionState, detail: String?, attempt: Int, maxAttempts: Int, nextRetryMs: Long) {
            connectionState = state
            emit("onConnectionState", Arguments.createMap().apply {
                putString("state", state.wire)
                detail?.let { putString("detail", it) }
                if (attempt > 0) putInt("attempt", attempt)
                if (maxAttempts > 0) putInt("maxAttempts", maxAttempts)
                if (nextRetryMs > 0) putDouble("nextRetryMs", nextRetryMs.toDouble())
            })
        }

        override fun onPeerState(connected: Boolean, name: String?, resumed: Boolean) {
            peerName = if (connected) name else null // the Host's getState() uses this to know if a Client is there
            emit("onPeerState", Arguments.createMap().apply {
                putBoolean("connected", connected)
                if (name != null) putString("name", name) else putNull("name")
                if (resumed) putBoolean("resumed", true)
            })
        }

        override fun onIncomingCall(callId: String, from: String) {
            emit("onIncomingCall", Arguments.createMap().apply { putString("callId", callId); putString("from", from) })
        }

        override fun onCallState(state: CallState, callId: String?, reason: CallEndReason?, detail: String?) {
            callState = state
            this@P2PCallModule.callId = callId
            when (state) {
                CallState.CONNECTING -> audio.start(speaker = true)
                CallState.ENDED -> {
                    audio.stop()
                    micBeforeInterruption = null
                    afterCallEnded()
                }
                else -> Unit
            }
            emit("onCallState", Arguments.createMap().apply {
                putString("state", state.wire)
                if (callId != null) putString("callId", callId) else putNull("callId")
                reason?.let { putString("reason", it.name) }
                detail?.let { putString("detail", it) }
            })
        }

        override fun onMediaState(local: MediaInfo, remote: RemoteMedia) {
            emit("onMediaState", Arguments.createMap().apply {
                putMap("local", Arguments.createMap().apply {
                    putBoolean("mic", local.mic); putBoolean("camera", local.camera); putString("facing", local.facing.wire)
                })
                putMap("remote", Arguments.createMap().apply {
                    putBoolean("mic", remote.mic); putBoolean("camera", remote.camera); putBoolean("backgrounded", remote.backgrounded)
                })
            })
        }

        override fun onError(code: String, message: String) {
            emit("onError", Arguments.createMap().apply { putString("code", code); putString("message", message) })
        }
    }

    private fun emit(name: String, params: WritableMap?) {
        if (destroyed || jsListeners.get() == 0 || !reactContext.hasActiveReactInstance()) return
        try {
            reactContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit(name, params)
        } catch (e: Exception) {
            android.util.Log.w(TAG, "emit($name) failed: $e")
        }
    }

    @ReactMethod fun addListener(eventName: String) {
        jsListeners.incrementAndGet()
    }

    @ReactMethod fun removeListeners(count: Int) {
        // never below zero, even if JavaScript removes more than it added (a reload)
        while (true) {
            val cur = jsListeners.get()
            if (jsListeners.compareAndSet(cur, maxOf(0, cur - count))) break
        }
    }

    // ---- Module 1: Host ----------------------------------------------------------------------------------------

    @ReactMethod fun startLocalServer(options: ReadableMap?, promise: Promise) {
        io.execute {
            try {
                val explicitPort = if (options != null && options.hasKey("port") && !options.isNull("port")) options.getInt("port") else null
                val hostName = options?.takeIf { it.hasKey("hostName") && !it.isNull("hostName") }?.getString("hostName")
                    ?.takeIf { it.isNotBlank() } ?: Build.MODEL
                val info = synchronized(this) {
                    if (role != Role.NONE) throw P2PException(ErrorCode.ALREADY_RUNNING, "Already running as ${role.wire}")
                    val h = HostCoordinator(WsHostTransport(config.connectionLostTimeoutSec), engine, scheduler, config, events, hostName) { RoomIds.create() }
                    val port = try {
                        h.start(explicitPort ?: DEFAULT_PORT)
                    } catch (e: P2PException) {
                        // the default port is busy: take any free one. An explicit port is the caller's choice and is reported.
                        if (e.code == ErrorCode.PORT_IN_USE && explicitPort == null) h.start(0) else throw e
                    }
                    host = h
                    role = Role.HOST
                    ServerInfo(h.currentRoomId!!, port, hostName, NetworkUtils.localAddresses()).also { server = it }
                }
                nsd.register(info.roomId, info.port, info.hostName)
                CallForegroundService.start(reactContext, CallForegroundService.Mode.HOSTING)
                network.start()
                connectionState = ConnectionState.CONNECTED
                emit("onServerState", Arguments.createMap().apply { putBoolean("running", true); putMap("server", info.toMap()) })
                promise.resolve(info.toMap())
            } catch (e: P2PException) {
                promise.reject(e.code, e.message)
            } catch (t: Throwable) {
                promise.reject(ErrorCode.INTERNAL, t.message ?: "Could not start the server", t)
            }
        }
    }

    @ReactMethod fun stopLocalServer(promise: Promise) {
        val h = synchronized(this) { host.also { host = null; if (role == Role.HOST) role = Role.NONE; server = null } }
        if (h == null) {
            promise.resolve(null)
            return
        }
        scheduler.post {
            h.stopNow()
            nsd.unregister()
            audio.stop()
            network.stop()
            CallForegroundService.stop(reactContext)
            connectionState = ConnectionState.IDLE
            callState = CallState.IDLE
            peerName = null
            emit("onServerState", Arguments.createMap().apply { putBoolean("running", false); putNull("server") })
            promise.resolve(null)
        }
    }

    @ReactMethod fun getLocalAddresses(promise: Promise) {
        promise.resolve(addressesToArray(NetworkUtils.localAddresses()))
    }

    // ---- Module 1: Client --------------------------------------------------------------------------------------

    @ReactMethod fun startDiscovery(promise: Promise) {
        try {
            nsd.startDiscovery()
            promise.resolve(null)
        } catch (t: Throwable) {
            promise.reject(ErrorCode.INTERNAL, t.message, t)
        }
    }

    @ReactMethod fun stopDiscovery(promise: Promise) {
        nsd.stopDiscovery()
        promise.resolve(null)
    }

    @ReactMethod fun connectToHost(ip: String, port: Int, roomId: String, clientName: String?, promise: Promise) {
        val c = try {
            synchronized(this) {
                if (role == Role.HOST) throw P2PException(ErrorCode.BAD_STATE, "This phone is hosting. Stop the server first.")
                role = Role.CLIENT
                client ?: ClientCoordinator(
                    transportFactory = { WsClientTransport(config.connectionLostTimeoutSec) },
                    engine = engine, scheduler = scheduler, config = config, events = events,
                    clientName = clientName?.takeIf { it.isNotBlank() } ?: Build.MODEL,
                    clientId = UUID.randomUUID().toString()
                ).also { client = it }
            }
        } catch (e: P2PException) {
            promise.reject(e.code, e.message)
            return
        }
        network.start()
        scheduler.post {
            c.connect(ip.trim(), port, roomId.trim().uppercase()) { ok, code, message ->
                if (ok) promise.resolve(null) else promise.reject(code ?: ErrorCode.INTERNAL, message)
            }
        }
    }

    @ReactMethod fun disconnect(promise: Promise) {
        val c = synchronized(this) { client.also { client = null; if (role == Role.CLIENT) role = Role.NONE } }
        if (c == null) {
            promise.resolve(null)
            return
        }
        scheduler.post {
            c.disconnect()
            audio.stop()
            network.stop()
            CallForegroundService.stop(reactContext)
            connectionState = ConnectionState.IDLE
            promise.resolve(null)
        }
    }

    // ---- Module 2: calls ---------------------------------------------------------------------------------------

    @ReactMethod fun startVideoCall(promise: Promise) {
        val c = synchronized(this) { client }
        if (c == null) { promise.reject(ErrorCode.NOT_CONNECTED, "Not connected to a Host"); return }
        if (!micGranted()) { promise.reject(ErrorCode.PERMISSION_DENIED, "The microphone permission is needed for a call"); return }
        CallForegroundService.start(reactContext, CallForegroundService.Mode.IN_CALL) // while the app is visible
        scheduler.post {
            try {
                val id = c.startCall(cameraGranted())
                promise.resolve(Arguments.createMap().apply { putString("callId", id) })
            } catch (e: P2PException) {
                afterCallEnded()
                promise.reject(e.code, e.message)
            }
        }
    }

    @ReactMethod fun acceptCall(promise: Promise) {
        val h = synchronized(this) { host }
        if (h == null) { promise.reject(ErrorCode.NO_CALL, "Not hosting"); return }
        if (!micGranted()) { promise.reject(ErrorCode.PERMISSION_DENIED, "The microphone permission is needed for a call"); return }
        CallForegroundService.start(reactContext, CallForegroundService.Mode.IN_CALL)
        scheduler.post {
            try {
                h.leg.accept(cameraGranted())
                promise.resolve(null)
            } catch (e: P2PException) {
                promise.reject(e.code, e.message)
            }
        }
    }

    @ReactMethod fun rejectCall(reason: String?, promise: Promise) {
        val h = synchronized(this) { host }
        if (h == null) { promise.reject(ErrorCode.NO_CALL, "Not hosting"); return }
        scheduler.post {
            try {
                h.leg.reject(reason?.takeIf { it.isNotBlank() } ?: "REJECTED")
                promise.resolve(null)
            } catch (e: P2PException) {
                promise.reject(e.code, e.message)
            }
        }
    }

    @ReactMethod fun endCall(promise: Promise) {
        val leg = currentLeg()
        if (leg == null) { promise.resolve(null); return }
        scheduler.post {
            leg.hangUp() // nothing happens if there is no call
            promise.resolve(null)
        }
    }

    @ReactMethod fun toggleMicrophone(promise: Promise) = withLiveLeg(promise) { leg ->
        val enable = !leg.localMedia().mic
        leg.setMic(enable)
        promise.resolve(Arguments.createMap().apply { putBoolean("enabled", enable) })
    }

    @ReactMethod fun toggleCamera(promise: Promise) = withLiveLeg(promise) { leg ->
        val enable = !leg.localMedia().camera
        leg.setCamera(enable)
        promise.resolve(Arguments.createMap().apply { putBoolean("enabled", enable) })
    }

    @ReactMethod fun switchCamera(promise: Promise) = withLiveLeg(promise) { leg ->
        leg.switchCamera { facing ->
            if (facing == null) promise.reject(ErrorCode.BAD_STATE, "The camera could not be switched")
            else promise.resolve(Arguments.createMap().apply { putString("facing", facing.wire) })
        }
    }

    @ReactMethod fun setSpeakerphone(on: Boolean, promise: Promise) {
        promise.resolve(audio.setSpeaker(on))
    }

    private fun withLiveLeg(promise: Promise, block: (CallLeg) -> Unit) {
        val leg = currentLeg()
        if (leg == null) { promise.reject(ErrorCode.NO_CALL, "No call in progress"); return }
        scheduler.post {
            if (!leg.isLive) { promise.reject(ErrorCode.NO_CALL, "No call in progress"); return@post }
            try {
                block(leg)
            } catch (e: P2PException) {
                promise.reject(e.code, e.message)
            }
        }
    }

    // ---- support -----------------------------------------------------------------------------------------------

    @ReactMethod fun hasPermissions(promise: Promise) {
        promise.resolve(Arguments.createMap().apply {
            putBoolean("camera", cameraGranted())
            putBoolean("microphone", micGranted())
            putBoolean("notifications", Build.VERSION.SDK_INT < 33 || granted(Manifest.permission.POST_NOTIFICATIONS))
        })
    }

    @ReactMethod fun getState(promise: Promise) {
        val leg = currentLeg()
        scheduler.post {
            val media = leg?.localMedia()
            val (r, s) = synchronized(this) { role to server }
            promise.resolve(Arguments.createMap().apply {
                putString("role", r.wire)
                putString("connection", connectionState.wire)
                putString("call", callState.wire)
                if (callId != null) putString("callId", callId) else putNull("callId")
                putString("roomId", s?.roomId ?: synchronized(this@P2PCallModule) { client?.hostRoomId })
                if (s != null) putMap("server", s.toMap()) else putNull("server")
                if (peerName != null) putString("peerName", peerName) else putNull("peerName")
                putBoolean("mic", media?.mic ?: true)
                putBoolean("camera", media?.camera ?: false)
                putString("facing", (media?.facing ?: engine.facing).wire)
                putBoolean("speaker", audio.speakerOn)
                putBoolean("cameraAvailable", engine.hasCamera && cameraGranted())
            })
        }
    }

    @ReactMethod fun getDebugStats(promise: Promise) {
        val (h, c) = synchronized(this) { host to client }
        promise.resolve(Arguments.createMap().apply {
            putInt("peerConnections", RtcCounters.peerConnections.get())
            putInt("videoCapturers", RtcCounters.videoCapturers.get())
            putInt("videoSources", RtcCounters.videoSources.get())
            putInt("audioSources", RtcCounters.audioSources.get())
            putInt("localVideoTracks", RtcCounters.localVideoTracks.get())
            putInt("localAudioTracks", RtcCounters.localAudioTracks.get())
            putInt("remoteVideoTracks", RtcCounters.remoteVideoTracks.get())
            putInt("renderers", RtcCounters.renderers.get())
            putInt("nativeEventListeners", jsListeners.get())
            putBoolean("socketOpen", if (h != null) h.peerConnected else connectionState == ConnectionState.CONNECTED && c != null)
            putBoolean("serverRunning", h?.isRunning == true)
            putBoolean("foregroundService", CallForegroundService.running)
            putBoolean("audioFocusHeld", audio.focusHeld)
            putString("audioMode", audio.modeName)
            putBoolean("nsdRegistered", nsd.registered)
            putBoolean("nsdDiscovering", nsd.discovering)
            putBoolean("multicastLock", nsd.multicastLockHeld)
            putBoolean("networkCallback", network.registered)
        })
    }

    // ---- callbacks from Android --------------------------------------------------------------------------------

    private fun onHostFound(f: FoundHost) {
        emit("onHostFound", Arguments.createMap().apply {
            putString("name", f.name); putString("host", f.host); putInt("port", f.port); putString("roomId", f.roomId)
        })
    }

    private fun onHostLost(name: String, roomId: String) {
        emit("onHostLost", Arguments.createMap().apply { putString("name", name); putString("roomId", roomId) })
    }

    private fun onNetwork(online: Boolean, addresses: List<LocalAddress>, addressesChanged: Boolean) {
        emit("onNetworkState", Arguments.createMap().apply { putBoolean("online", online) })
        val (h, c) = synchronized(this) { host to client }
        if (h != null && addressesChanged) {
            synchronized(this) { server = server?.copy(addresses = addresses) }
            emit("onAddressesChanged", Arguments.createMap().apply { putArray("addresses", addressesToArray(addresses)) })
            nsd.reregister()
        }
        if (c != null && online) scheduler.post { c.onNetworkAvailable() }
    }

    private fun onAudioInterruption(began: Boolean, reason: String) {
        scheduler.post {
            val leg = currentLeg()
            if (leg != null && leg.isLive) {
                if (began) {
                    if (micBeforeInterruption == null) micBeforeInterruption = leg.localMedia().mic
                    leg.setMic(false) // nobody should hear a call through another app's audio
                } else {
                    micBeforeInterruption?.let { leg.setMic(it) }
                    micBeforeInterruption = null
                }
            }
            emit("onAudioInterruption", Arguments.createMap().apply {
                putString("state", if (began) "began" else "ended"); putString("reason", reason)
            })
        }
    }

    /** A call is over: the foreground service goes back to what the role needs. */
    private fun afterCallEnded() {
        val hosting = synchronized(this) { role == Role.HOST }
        if (hosting) CallForegroundService.start(reactContext, CallForegroundService.Mode.HOSTING)
        else CallForegroundService.stop(reactContext)
    }

    // ---- app lifecycle -----------------------------------------------------------------------------------------

    override fun onHostPause() {
        scheduler.post { currentLeg()?.setBackgrounded(true) }
    }

    override fun onHostResume() {
        scheduler.post { currentLeg()?.setBackgrounded(false) }
    }

    override fun onHostDestroy() {
        shutdownAll()
    }

    override fun invalidate() {
        shutdownAll()
        super.invalidate()
    }

    /** Releases everything this module ever started. Safe to call more than once. */
    private fun shutdownAll() {
        if (destroyed) return
        destroyed = true
        reactContext.removeLifecycleEventListener(this)
        val (h, c) = synchronized(this) { Pair(host, client).also { host = null; client = null; role = Role.NONE; server = null } }
        val done = CountDownLatch(1)
        scheduler.post {
            try {
                h?.stopNow()
                c?.shutdownNow()
            } finally {
                done.countDown()
            }
        }
        done.await(3, TimeUnit.SECONDS)
        nsd.stopAll()
        network.stop()
        audio.stop()
        CallForegroundService.stop(reactContext)
        engine.release()
        scheduler.shutdown()
        io.shutdownNow()
    }

    // ---- helpers -----------------------------------------------------------------------------------------------

    private fun currentLeg(): CallLeg? = synchronized(this) { host?.leg ?: client?.leg }

    private fun granted(permission: String) =
        ContextCompat.checkSelfPermission(reactContext, permission) == PackageManager.PERMISSION_GRANTED

    private fun micGranted() = granted(Manifest.permission.RECORD_AUDIO)
    private fun cameraGranted() = granted(Manifest.permission.CAMERA)

    private fun addressesToArray(list: List<LocalAddress>) = Arguments.createArray().apply {
        list.forEach { pushMap(Arguments.createMap().apply { putString("ip", it.ip); putString("iface", it.iface) }) }
    }

    private fun ServerInfo.toMap(): WritableMap = Arguments.createMap().apply {
        putString("roomId", roomId)
        putInt("port", port)
        putString("hostName", hostName)
        putArray("addresses", addressesToArray(addresses))
    }

    companion object {
        private const val TAG = "P2PCallModule"
    }
}
