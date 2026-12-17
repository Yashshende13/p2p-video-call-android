package com.p2pvideocall.p2pcall.discovery

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.util.Log
import com.p2pvideocall.p2pcall.core.SERVICE_TYPE
import java.net.Inet4Address
import java.util.ArrayDeque

data class FoundHost(val name: String, val host: String, val port: Int, val roomId: String)

/**
 * Local device discovery with Android NSD (mDNS / DNS-SD). The Host registers "_p2pcall._tcp" with its room ID in the
 * service text; the Client discovers and resolves it. A multicast lock is held while either is active, because many
 * phones drop mDNS packets without it. Some routers and hotspots block multicast: manual IP entry is the fallback.
 */
class NsdDiscovery(
    context: Context,
    private val onFound: (FoundHost) -> Unit,
    private val onLost: (name: String, roomId: String) -> Unit
) {
    private val appContext = context.applicationContext
    private val nsd = appContext.getSystemService(Context.NSD_SERVICE) as NsdManager
    private val wifi = appContext.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
    private var multicastLock: WifiManager.MulticastLock? = null

    @Volatile var registered = false
        private set
    @Volatile var discovering = false
        private set
    val multicastLockHeld: Boolean get() = multicastLock?.isHeld == true

    private var registrationListener: NsdManager.RegistrationListener? = null
    private var discoveryListener: NsdManager.DiscoveryListener? = null
    private var lastRegistration: Triple<String, Int, String>? = null // roomId, port, hostName

    // NSD can resolve only one service at a time: found services wait in a queue
    private val resolveQueue = ArrayDeque<NsdServiceInfo>()
    private var resolving = false
    private val roomByServiceName = HashMap<String, String>()
    private var ownRoomId: String? = null

    // ---- Host: advertise ---------------------------------------------------------------------------------------

    @Synchronized
    fun register(roomId: String, port: Int, hostName: String) {
        unregister()
        ownRoomId = roomId
        lastRegistration = Triple(roomId, port, hostName)
        acquireLock()
        val info = NsdServiceInfo().apply {
            serviceName = "P2PCall-$roomId"
            serviceType = SERVICE_TYPE
            setPort(port)
            setAttribute("room", roomId)
            setAttribute("name", hostName)
            setAttribute("v", "1")
        }
        val listener = object : NsdManager.RegistrationListener {
            override fun onServiceRegistered(serviceInfo: NsdServiceInfo) { registered = true }
            override fun onRegistrationFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
                registered = false
                Log.w(TAG, "NSD registration failed: $errorCode")
            }
            override fun onServiceUnregistered(serviceInfo: NsdServiceInfo) { registered = false }
            override fun onUnregistrationFailed(serviceInfo: NsdServiceInfo, errorCode: Int) { registered = false }
        }
        registrationListener = listener
        try {
            nsd.registerService(info, NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (e: Exception) {
            Log.w(TAG, "registerService threw: $e")
            registrationListener = null
            releaseLockIfIdle()
        }
    }

    /** The network changed: advertise again so the service is visible on the new network. */
    @Synchronized
    fun reregister() {
        lastRegistration?.let { (room, port, name) -> if (registrationListener != null) register(room, port, name) }
    }

    @Synchronized
    fun unregister() {
        registrationListener?.let { runCatching { nsd.unregisterService(it) } }
        registrationListener = null
        registered = false
        releaseLockIfIdle()
    }

    // ---- Client: find ------------------------------------------------------------------------------------------

    @Synchronized
    fun startDiscovery() {
        if (discoveryListener != null) return
        acquireLock()
        val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(serviceType: String) { discovering = true }
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
                discovering = false
                Log.w(TAG, "NSD discovery failed: $errorCode")
                synchronized(this@NsdDiscovery) { discoveryListener = null; releaseLockIfIdle() }
            }
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) { discovering = false }
            override fun onDiscoveryStopped(serviceType: String) { discovering = false }
            override fun onServiceFound(serviceInfo: NsdServiceInfo) {
                if (!serviceInfo.serviceType.trim('.').startsWith(SERVICE_TYPE.trim('.'))) return
                enqueueResolve(serviceInfo)
            }
            override fun onServiceLost(serviceInfo: NsdServiceInfo) {
                val room = synchronized(this@NsdDiscovery) { roomByServiceName.remove(serviceInfo.serviceName) } ?: return
                onLost(serviceInfo.serviceName, room)
            }
        }
        discoveryListener = listener
        try {
            nsd.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (e: Exception) {
            Log.w(TAG, "discoverServices threw: $e")
            discoveryListener = null
            releaseLockIfIdle()
        }
    }

    @Synchronized
    fun stopDiscovery() {
        discoveryListener?.let { runCatching { nsd.stopServiceDiscovery(it) } }
        discoveryListener = null
        discovering = false
        resolveQueue.clear()
        roomByServiceName.clear()
        releaseLockIfIdle()
    }

    @Synchronized
    fun stopAll() {
        stopDiscovery()
        unregister()
        lastRegistration = null
    }

    // ---- resolving ---------------------------------------------------------------------------------------------

    @Synchronized
    private fun enqueueResolve(info: NsdServiceInfo) {
        resolveQueue.add(info)
        pumpResolve()
    }

    @Synchronized
    private fun pumpResolve() {
        if (resolving) return
        val next = resolveQueue.poll() ?: return
        resolving = true
        val done = { synchronized(this) { resolving = false; pumpResolve() } }
        try {
            @Suppress("DEPRECATION")
            nsd.resolveService(next, object : NsdManager.ResolveListener {
                override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
                    Log.w(TAG, "resolve failed: $errorCode")
                    done()
                }

                override fun onServiceResolved(serviceInfo: NsdServiceInfo) {
                    try {
                        handleResolved(serviceInfo)
                    } finally {
                        done()
                    }
                }
            })
        } catch (e: Exception) {
            Log.w(TAG, "resolveService threw: $e")
            done()
        }
    }

    private fun handleResolved(info: NsdServiceInfo) {
        val ip = ipv4Of(info) ?: return
        val attrs = info.attributes
        val room = attrs["room"]?.toString(Charsets.UTF_8) ?: return
        if (room == ownRoomId) return // never list this phone's own room
        val name = attrs["name"]?.toString(Charsets.UTF_8) ?: info.serviceName
        synchronized(this) { roomByServiceName[info.serviceName] = room }
        onFound(FoundHost(name, ip, info.port, room))
    }

    private fun ipv4Of(info: NsdServiceInfo): String? {
        if (Build.VERSION.SDK_INT >= 34) {
            val v4 = info.hostAddresses.firstOrNull { it is Inet4Address }
            if (v4 != null) return v4.hostAddress
        }
        @Suppress("DEPRECATION")
        val host = info.host
        return (host as? Inet4Address)?.hostAddress
    }

    // ---- multicast lock ----------------------------------------------------------------------------------------

    private fun acquireLock() {
        if (multicastLock == null) {
            multicastLock = wifi.createMulticastLock("p2pcall-mdns").apply { setReferenceCounted(false) }
        }
        runCatching { if (multicastLock?.isHeld != true) multicastLock?.acquire() }
    }

    private fun releaseLockIfIdle() {
        if (registrationListener == null && discoveryListener == null) {
            runCatching { if (multicastLock?.isHeld == true) multicastLock?.release() }
        }
    }

    companion object {
        private const val TAG = "P2PCallNsd"
    }
}
