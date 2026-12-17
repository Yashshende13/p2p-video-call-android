package com.p2pvideocall.p2pcall.service

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Keeps the process (and so the Host server, the socket and the call audio) alive while the app is in the background.
 * HOSTING: the server is running. IN_CALL: a call is on (adds the microphone type so audio keeps flowing).
 * The camera is NOT kept running in the background: video is paused instead (docs/LIFECYCLE.md).
 */
class CallForegroundService : Service() {

    enum class Mode { HOSTING, IN_CALL }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        running = true
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val mode = Mode.values().getOrElse(intent?.getIntExtra(EXTRA_MODE, 0) ?: 0) { Mode.HOSTING }
        createChannel()
        val notification = buildNotification(mode)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                var types = ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                val micGranted = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                if (mode == Mode.IN_CALL && micGranted && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                }
                ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, types)
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (e: Exception) {
            // Android may refuse (for example: started while the app is in the background). The call itself still works
            // while the app is visible, so this is reported but not fatal.
            android.util.Log.w(TAG, "Could not start the foreground service: $e")
            stopSelf()
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        running = false
        super.onDestroy()
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(NotificationManager::class.java)
            if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                nm.createNotificationChannel(NotificationChannel(CHANNEL_ID, "Calls and hosting", NotificationManager.IMPORTANCE_LOW))
            }
        }
    }

    private fun buildNotification(mode: Mode): Notification {
        val launch = packageManager.getLaunchIntentForPackage(packageName)
        val pending = PendingIntent.getActivity(
            this, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val text = if (mode == Mode.IN_CALL) "Video call in progress" else "Hosting a room on this network"
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("P2P Call")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.stat_sys_phone_call)
            .setOngoing(true)
            .setContentIntent(pending)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .build()
    }

    companion object {
        private const val TAG = "P2PCallService"
        private const val CHANNEL_ID = "p2pcall_ongoing"
        private const val NOTIFICATION_ID = 4242
        private const val EXTRA_MODE = "mode"

        @Volatile var running = false
            private set

        /** Start or update the service. Must be called while the app is visible. Never throws. */
        fun start(context: Context, mode: Mode) {
            try {
                val intent = Intent(context, CallForegroundService::class.java).putExtra(EXTRA_MODE, mode.ordinal)
                ContextCompat.startForegroundService(context, intent)
            } catch (e: Exception) {
                android.util.Log.w(TAG, "Foreground service start refused: $e")
            }
        }

        fun stop(context: Context) {
            try {
                context.stopService(Intent(context, CallForegroundService::class.java))
            } catch (_: Exception) {
            }
        }
    }
}
