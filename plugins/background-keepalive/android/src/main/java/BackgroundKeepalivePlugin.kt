package com.xinyuan.readingpartner.keepalive

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@TauriPlugin
class BackgroundKeepalivePlugin(private val activity: Activity) : Plugin(activity) {
    private val context: Context = activity.applicationContext
    @Volatile private var inForeground = true

    override fun onResume() {
        inForeground = true
        if (BackgroundKeepaliveService.desiredActive && !BackgroundKeepaliveService.isRunning) {
            startServiceSafe()
        }
    }

    override fun onStop() {
        inForeground = false
    }

    @Command
    fun begin(invoke: Invoke) {
        val args = invoke.getArgs()
        val title = clean(args.opt("title") as? String, BackgroundKeepaliveService.DEFAULT_TITLE)
        val subtitle = clean(args.opt("subtitle") as? String, BackgroundKeepaliveService.DEFAULT_SUBTITLE)
        val userInitiated = args.optBoolean("userInitiated", false)

        if (!userInitiated) {
            invoke.resolve(statusJson())
            return
        }

        BackgroundKeepaliveService.desiredActive = true
        BackgroundKeepaliveService.currentTitle = title
        BackgroundKeepaliveService.currentSubtitle = subtitle

        if (BackgroundKeepaliveService.isRunning) {
            BackgroundKeepaliveService.updateNotification(context, title, subtitle)
        } else if (inForeground) {
            startServiceSafe()
        } else {
            Log.i(TAG, "RP-KEEPALIVE android begin deferred until foreground")
        }
        invoke.resolve(statusJson())
    }

    @Command
    fun update(invoke: Invoke) {
        val args = invoke.getArgs()
        val title = clean(args.opt("title") as? String, BackgroundKeepaliveService.currentTitle)
        val subtitle = clean(args.opt("subtitle") as? String, BackgroundKeepaliveService.currentSubtitle)
        BackgroundKeepaliveService.currentTitle = title
        BackgroundKeepaliveService.currentSubtitle = subtitle
        if (BackgroundKeepaliveService.isRunning) {
            BackgroundKeepaliveService.updateNotification(context, title, subtitle)
        }
        invoke.resolve(statusJson())
    }

    @Command
    fun end(invoke: Invoke) {
        BackgroundKeepaliveService.desiredActive = false
        try {
            context.stopService(Intent(context, BackgroundKeepaliveService::class.java))
        } catch (e: Exception) {
            Log.w(TAG, "RP-KEEPALIVE android stopService failed", e)
        }
        invoke.resolve(statusJson())
    }

    @Command
    fun status(invoke: Invoke) {
        invoke.resolve(statusJson())
    }

    private fun startServiceSafe() {
        val intent = Intent(context, BackgroundKeepaliveService::class.java).apply {
            putExtra(BackgroundKeepaliveService.EXTRA_TITLE, BackgroundKeepaliveService.currentTitle)
            putExtra(BackgroundKeepaliveService.EXTRA_SUBTITLE, BackgroundKeepaliveService.currentSubtitle)
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
            BackgroundKeepaliveService.lastError = null
        } catch (e: Exception) {
            BackgroundKeepaliveService.lastError = e.message ?: e.javaClass.simpleName
            Log.e(TAG, "RP-KEEPALIVE android startService failed", e)
        }
    }

    private fun statusJson(): JSObject {
        val running = BackgroundKeepaliveService.isRunning
        val desired = BackgroundKeepaliveService.desiredActive
        val error = BackgroundKeepaliveService.lastError
        val out = JSObject()
            .put("active", running || desired)
            .put("mode", if (running) "android-short-service" else if (desired) "android-pending" else "inactive")
            .put("bgTaskActive", running)
            .put("continuedActive", false)
            .put("continuedPending", desired && !running)
            .put("expiredCount", BackgroundKeepaliveService.expiredCount.get())
        if (error != null) out.put("error", error)
        return out
    }

    private fun clean(value: String?, fallback: String): String {
        val trimmed = value?.trim() ?: ""
        return if (trimmed.isEmpty()) fallback else trimmed
    }

    companion object {
        private const val TAG = "BackgroundKeepalive"
    }
}
