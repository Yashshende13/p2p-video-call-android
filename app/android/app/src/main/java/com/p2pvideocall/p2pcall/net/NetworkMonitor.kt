package com.p2pvideocall.p2pcall.net

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkRequest
import android.os.Handler
import android.os.Looper
import com.p2pvideocall.p2pcall.core.LocalAddress

/**
 * Watches for the local network coming and going (Wi-Fi off, hotspot on, changing access point). "Online" here means
 * the phone has an IPv4 address on a local network, not that the internet works: this app needs no internet.
 * Changes are debounced because Android sends several callbacks for one change.
 */
class NetworkMonitor(
    context: Context,
    private val onChange: (online: Boolean, addresses: List<LocalAddress>, addressesChanged: Boolean) -> Unit
) {
    private val cm = context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val handler = Handler(Looper.getMainLooper())
    private var callback: ConnectivityManager.NetworkCallback? = null
    private var lastOnline: Boolean? = null
    private var lastAddresses: List<LocalAddress> = emptyList()

    val registered: Boolean get() = callback != null

    private val check = Runnable {
        val addresses = NetworkUtils.localAddresses()
        val online = addresses.isNotEmpty()
        val changedAddresses = addresses != lastAddresses
        if (online != lastOnline || changedAddresses) {
            lastOnline = online
            lastAddresses = addresses
            onChange(online, addresses, changedAddresses)
        }
    }

    @Synchronized
    fun start() {
        if (callback != null) return
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) = schedule()
            override fun onLost(network: Network) = schedule()
            override fun onLinkPropertiesChanged(network: Network, linkProperties: android.net.LinkProperties) = schedule()
        }
        callback = cb
        try {
            cm.registerNetworkCallback(NetworkRequest.Builder().build(), cb)
        } catch (e: Exception) {
            callback = null
            return
        }
        schedule()
    }

    @Synchronized
    fun stop() {
        handler.removeCallbacks(check)
        callback?.let { runCatching { cm.unregisterNetworkCallback(it) } }
        callback = null
        lastOnline = null
        lastAddresses = emptyList()
    }

    private fun schedule() {
        handler.removeCallbacks(check)
        handler.postDelayed(check, 400)
    }
}
