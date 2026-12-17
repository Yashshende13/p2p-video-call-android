package com.p2pvideocall.p2pcall.net

import com.p2pvideocall.p2pcall.core.LocalAddress
import java.net.Inet4Address
import java.net.NetworkInterface
import java.security.SecureRandom

object NetworkUtils {
    /**
     * IPv4 addresses a Client on the same Wi-Fi or hotspot could use. Wi-Fi and hotspot interfaces come first.
     * Loopback, link-local and interfaces that are down are left out.
     */
    fun localAddresses(): List<LocalAddress> {
        val list = ArrayList<LocalAddress>()
        val interfaces = try {
            NetworkInterface.getNetworkInterfaces()?.toList().orEmpty()
        } catch (_: Exception) {
            emptyList()
        }
        for (nif in interfaces) {
            val usable = try {
                nif.isUp && !nif.isLoopback
            } catch (_: Exception) {
                false
            }
            if (!usable) continue
            for (addr in nif.inetAddresses) {
                if (addr is Inet4Address && !addr.isLoopbackAddress && !addr.isLinkLocalAddress) {
                    list.add(LocalAddress(addr.hostAddress ?: continue, nif.name))
                }
            }
        }
        return list.sortedBy { rank(it.iface) }
    }

    private fun rank(name: String): Int = when {
        name.startsWith("wlan") || name.startsWith("swlan") || name.startsWith("ap") || name.startsWith("softap") -> 0
        name.startsWith("eth") || name.startsWith("en") -> 1
        name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("v4-") -> 3
        else -> 2
    }
}

object RoomIds {
    // no 0/O/1/I/L so a code read out loud or typed from a screen is hard to get wrong
    private const val ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
    private val random = SecureRandom()

    fun create(length: Int = 6): String = buildString(length) {
        repeat(length) { append(ALPHABET[random.nextInt(ALPHABET.length)]) }
    }
}
