package com.xinyuan.readingpartner.keepalive

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

// Main-process shortService foreground service (API 34+ 3-minute budget, no
// extra FGS type permission required). Keeps the WebView and Rust runtime at
// foreground priority when the user switches to another app mid-turn.
class BackgroundKeepaliveService : Service() {
    private var foreground = false
    private val timedOutThisRun = AtomicBoolean(false)

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        intent?.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() }?.let { currentTitle = it }
        intent?.getStringExtra(EXTRA_SUBTITLE)?.takeIf { it.isNotBlank() }?.let { currentSubtitle = it }

        timedOutThisRun.set(false)
        // Always enter foreground first to satisfy startForegroundService()'s
        // 5-second contract even if end() arrived before onStartCommand ran.
        enterForeground(currentTitle, currentSubtitle)
        if (!desiredActive) {
            leaveForeground()
            stopSelf(startId)
        }
        return START_NOT_STICKY
    }

    override fun onTimeout(startId: Int) {
        handleTimeout(startId)
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        handleTimeout(startId)
    }

    private fun handleTimeout(startId: Int) {
        if (timedOutThisRun.compareAndSet(false, true)) {
            val count = expiredCount.incrementAndGet()
            Log.w(TAG, "RP-KEEPALIVE android shortService timed out count=$count")
        }
        leaveForeground()
        stopSelf(startId)
    }

    override fun onDestroy() {
        leaveForeground()
        isRunning = false
        super.onDestroy()
    }

    @Synchronized
    private fun enterForeground(title: String, subtitle: String) {
        try {
            val notification = buildNotification(this, title, subtitle)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
            foreground = true
            isRunning = true
            lastError = null
            Log.i(TAG, "RP-KEEPALIVE android entered foreground")
        } catch (e: Exception) {
            lastError = e.message ?: e.javaClass.simpleName
            isRunning = false
            Log.e(TAG, "RP-KEEPALIVE android startForeground failed", e)
            stopSelf()
        }
    }

    @Synchronized
    private fun leaveForeground() {
        isRunning = false
        if (!foreground) return
        try {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } catch (e: Exception) {
            Log.w(TAG, "RP-KEEPALIVE android stopForeground failed", e)
        }
        foreground = false
    }

    companion object {
        private const val TAG = "BackgroundKeepalive"
        private const val CHANNEL_ID = "ai-keepalive"
        private const val CHANNEL_NAME = "AI background tasks"
        private const val NOTIFICATION_ID = 7302

        const val EXTRA_TITLE = "title"
        const val EXTRA_SUBTITLE = "subtitle"
        const val DEFAULT_TITLE = "Lumen is working"
        const val DEFAULT_SUBTITLE = "Working in background..."

        @Volatile var desiredActive = false
        @Volatile var isRunning = false
        @Volatile var currentTitle = DEFAULT_TITLE
        @Volatile var currentSubtitle = DEFAULT_SUBTITLE
        @Volatile var lastError: String? = null
        val expiredCount = AtomicInteger(0)

        fun buildNotification(context: Context, title: String, subtitle: String): Notification {
            val manager = context.getSystemService(NotificationManager::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager != null) {
                manager.createNotificationChannel(
                    NotificationChannel(CHANNEL_ID, CHANNEL_NAME, NotificationManager.IMPORTANCE_LOW)
                )
            }
            val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Notification.Builder(context, CHANNEL_ID)
            } else {
                @Suppress("DEPRECATION")
                Notification.Builder(context)
            }
            builder
                .setSmallIcon(context.applicationInfo.icon)
                .setContentTitle(title)
                .setContentText(subtitle)
                .setOngoing(true)
            val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
            if (launchIntent != null) {
                launchIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                val pendingIntent = PendingIntent.getActivity(
                    context,
                    0,
                    launchIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                builder.setContentIntent(pendingIntent)
            }
            return builder.build()
        }

        fun updateNotification(context: Context, title: String, subtitle: String) {
            if (!isRunning) return
            try {
                val manager = context.getSystemService(NotificationManager::class.java) ?: return
                manager.notify(NOTIFICATION_ID, buildNotification(context, title, subtitle))
            } catch (e: Exception) {
                Log.w(TAG, "RP-KEEPALIVE android notify update failed", e)
            }
        }
    }
}
