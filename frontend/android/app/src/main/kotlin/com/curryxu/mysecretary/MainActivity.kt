package com.curryxu.mysecretary

import android.Manifest
import android.content.ContentUris
import android.content.ContentValues
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.provider.CalendarContract
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.util.TimeZone

class MainActivity : FlutterActivity() {
    private val SPEECH_CHANNEL = "com.example.mysecretary/speech"
    private val CALENDAR_CHANNEL = "com.example.mysecretary/calendar"
    private val CALENDAR_PERMISSION_REQUEST = 101
    // 要先读出、删掉以前写过的，所以读和写都要。旧版的引导页只要过「写」，这里再要一次，系统直接给，不会再弹
    private val CALENDAR_PERMISSIONS = arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)

    private var pendingCalendarResult: MethodChannel.Result? = null
    private var pendingCalendarEvents: List<Map<String, Any>>? = null
    // 等授权期间要记住这次同步的时间窗口，授权后才能只清理窗口内的旧事件
    private var pendingCalendarRangeStart: Long = 0L
    private var pendingCalendarRangeEnd: Long = 0L

    override fun onCreate(savedInstanceState: Bundle?) {
        CrashDiagnostics.install(this) // 放在最前面，引擎和插件初始化时的崩溃也能记下
        super.onCreate(savedInstanceState)
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        CrashDiagnostics.register(this, flutterEngine.dartExecutor.binaryMessenger)

        // 通道名沿用 speech，现在只剩 getTimezone（登录流程取系统时区）；语音识别已改为经后端转写
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, SPEECH_CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "getTimezone" -> result.success(TimeZone.getDefault().id)
                    else -> result.notImplemented()
                }
            }

        // Calendar channel
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CALENDAR_CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "syncEvents" -> {
                        @Suppress("UNCHECKED_CAST")
                        val events = call.argument<List<Map<String, Any>>>("events") ?: emptyList()
                        val rangeStart = call.argument<Long>("rangeStart") ?: 0L
                        val rangeEnd = call.argument<Long>("rangeEnd") ?: 0L

                        if (CALENDAR_PERMISSIONS.any {
                                ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
                            }) {
                            // 从后台切回来的同步，说了别弹
                            if (call.argument<Boolean>("ask") == false) {
                                result.error("PERMISSION_DENIED", "没有日历权限", null)
                                return@setMethodCallHandler
                            }
                            pendingCalendarResult = result
                            pendingCalendarEvents = events
                            pendingCalendarRangeStart = rangeStart
                            pendingCalendarRangeEnd = rangeEnd
                            ActivityCompat.requestPermissions(this, CALENDAR_PERMISSIONS, CALENDAR_PERMISSION_REQUEST)
                        } else {
                            val count = doSyncEvents(events, rangeStart, rangeEnd)
                            result.success(count)
                        }
                    }
                    else -> result.notImplemented()
                }
            }
    }

    private fun getOrCreateCalendarId(): Long? {
        // 查找现有的"我的秘书"日历
        val projection = arrayOf(CalendarContract.Calendars._ID, CalendarContract.Calendars.CALENDAR_DISPLAY_NAME)
        contentResolver.query(
            CalendarContract.Calendars.CONTENT_URI,
            projection, null, null, null
        )?.use { cursor ->
            while (cursor.moveToNext()) {
                val id = cursor.getLong(0)
                val name = cursor.getString(1)
                if (name == "我的秘书") return id
            }
        }

        // 找默认可写日历（accountType = LOCAL 或第一个可写）
        val calUri = CalendarContract.Calendars.CONTENT_URI
        val proj = arrayOf(
            CalendarContract.Calendars._ID,
            CalendarContract.Calendars.CALENDAR_DISPLAY_NAME,
            CalendarContract.Calendars.ACCOUNT_NAME,
            CalendarContract.Calendars.ACCOUNT_TYPE,
        )
        val sel = "${CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL} >= ${CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR}"
        contentResolver.query(calUri, proj, sel, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                return cursor.getLong(0)
            }
        }
        return null
    }

    private fun doSyncEvents(events: List<Map<String, Any>>, rangeStart: Long, rangeEnd: Long): Int {
        val calendarId = getOrCreateCalendarId() ?: return -1
        val tz = TimeZone.getDefault().id

        // 删除该时间段内本 APP 写入的旧事件
        val deleteUri = CalendarContract.Events.CONTENT_URI
        contentResolver.delete(
            deleteUri,
            "${CalendarContract.Events.CALENDAR_ID} = ? AND ${CalendarContract.Events.DTSTART} >= ? AND ${CalendarContract.Events.DTSTART} < ? AND ${CalendarContract.Events.DESCRIPTION} LIKE ?",
            arrayOf(calendarId.toString(), rangeStart.toString(), rangeEnd.toString(), "%[mysecretary:%")
        )

        // 写入新事件
        var count = 0
        for (event in events) {
            val title = event["title"] as? String ?: continue
            val startMs = (event["startMs"] as? Long) ?: (event["startMs"] as? Int)?.toLong() ?: continue
            val endMs = (event["endMs"] as? Long) ?: (event["endMs"] as? Int)?.toLong() ?: continue
            val description = event["description"] as? String ?: ""
            val taskId = event["taskId"] as? String ?: ""

            val values = ContentValues().apply {
                put(CalendarContract.Events.CALENDAR_ID, calendarId)
                put(CalendarContract.Events.TITLE, title)
                put(CalendarContract.Events.DESCRIPTION, "$description\n[mysecretary:$taskId]")
                put(CalendarContract.Events.DTSTART, startMs)
                put(CalendarContract.Events.DTEND, endMs)
                put(CalendarContract.Events.EVENT_TIMEZONE, tz)
                put(CalendarContract.Events.HAS_ALARM, 0)
            }
            contentResolver.insert(CalendarContract.Events.CONTENT_URI, values)
            count++
        }
        return count
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == CALENDAR_PERMISSION_REQUEST) {
            val granted = grantResults.isNotEmpty() && grantResults.all { it == PackageManager.PERMISSION_GRANTED }
            val result = pendingCalendarResult ?: return
            pendingCalendarResult = null
            if (granted) {
                val events = pendingCalendarEvents ?: emptyList()
                pendingCalendarEvents = null
                val count = doSyncEvents(events, pendingCalendarRangeStart, pendingCalendarRangeEnd)
                result.success(count)
            } else {
                result.error("PERMISSION_DENIED", "日历权限被拒绝", null)
            }
        }
    }

}
