package com.curryxu.mysecretary

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.annotation.RequiresApi
import androidx.core.content.pm.PackageInfoCompat
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodChannel
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.concurrent.thread

/**
 * 记下 Java 崩溃，并把系统留下的原生崩溃、无响应记录交给 Dart（services/crash/native_crash.dart）。
 * 这里不解析、不上报；自身的任何异常都吞掉。
 */
object CrashDiagnostics {
    private const val CHANNEL = "com.example.mysecretary/crash"
    private const val JAVA_CRASH_FILE = "java_crash.json"
    private const val MAX_FRAMES = 30
    private const val MAX_TRACE_BYTES = 8 * 1024 * 1024
    private var installed = false

    fun install(context: Context) {
        if (installed) return // 界面重建时不重复装
        installed = true
        val app = context.applicationContext
        val version = try {
            val info = app.packageManager.getPackageInfo(app.packageName, 0)
            "${info.versionName}+${PackageInfoCompat.getLongVersionCode(info)}"
        } catch (_: Throwable) {
            ""
        }
        // 随进程存着，退出记录里能读回来：补报时 App 可能已经升级了
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                app.getSystemService(ActivityManager::class.java).setProcessStateSummary(version.toByteArray())
            } catch (_: Throwable) {
            }
        }
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { crashed, error ->
            try {
                File(app.filesDir, JAVA_CRASH_FILE).writeText(describe(error, version))
            } catch (_: Throwable) {
            } finally {
                previous?.uncaughtException(crashed, error)
            }
        }
    }

    fun register(context: Context, messenger: BinaryMessenger) {
        val app = context.applicationContext
        val main = Handler(Looper.getMainLooper())
        MethodChannel(messenger, CHANNEL).setMethodCallHandler { call, result ->
            when (call.method) {
                "collect" -> {
                    val since = call.argument<Number>("since")?.toLong() ?: 0L
                    // 记录可能有几兆，不在主线程读
                    thread {
                        val data = mapOf("java" to readJavaCrash(app), "exits" to exits(app, since))
                        main.post { result.success(data) }
                    }
                }
                // Dart 存好之后才来删
                "clear" -> {
                    File(app.filesDir, JAVA_CRASH_FILE).delete()
                    result.success(null)
                }
                else -> result.notImplemented()
            }
        }
    }

    // 只写类名、方法名和行号；异常消息可能含用户内容，不写
    private fun describe(error: Throwable, version: String): String {
        var root = error
        for (i in 0 until 20) root = root.cause ?: break // 有上限，防止 cause 成环
        val frames = JSONArray()
        root.stackTrace.take(MAX_FRAMES).forEach {
            frames.put(JSONObject().put("class", it.className).put("method", it.methodName).put("line", it.lineNumber))
        }
        return JSONObject()
            .put("type", root.javaClass.name)
            .put("version", version)
            .put("timestamp", System.currentTimeMillis())
            .put("frames", frames)
            .toString()
    }

    private fun readJavaCrash(app: Context): String? = try {
        val file = File(app.filesDir, JAVA_CRASH_FILE)
        if (file.exists()) file.readText() else null
    } catch (_: Throwable) {
        null
    }

    private fun exits(app: Context, since: Long): List<Map<String, Any?>> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return emptyList()
        return try {
            var budget = MAX_TRACE_BYTES // 所有记录合计，避免占太多内存；系统按从新到旧给
            app.getSystemService(ActivityManager::class.java)
                .getHistoricalProcessExitReasons(app.packageName, 0, 0)
                .filter { it.timestamp > since && it.processName == app.packageName }
                .map { info ->
                    val trace = readTrace(info, budget)
                    budget -= trace?.size ?: 0
                    mapOf(
                        "reason" to info.reason,
                        "status" to info.status,
                        "timestamp" to info.timestamp,
                        "version" to info.processStateSummary?.toString(Charsets.UTF_8),
                        "trace" to trace,
                    )
                }
        } catch (_: Throwable) {
            emptyList()
        }
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private fun readTrace(info: ApplicationExitInfo, limit: Int): ByteArray? {
        if (info.reason != ApplicationExitInfo.REASON_CRASH_NATIVE && info.reason != ApplicationExitInfo.REASON_ANR) return null
        return try {
            info.traceInputStream?.use { input ->
                val out = ByteArrayOutputStream()
                val chunk = ByteArray(64 * 1024)
                while (true) {
                    val read = input.read(chunk)
                    if (read < 0) break
                    if (out.size() + read > limit) return null
                    out.write(chunk, 0, read)
                }
                out.toByteArray()
            }
        } catch (_: Throwable) {
            null
        }
    }
}
