package com.curryxu.mysecretary

import android.Manifest
import android.content.ContentUris
import android.content.ContentProviderOperation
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
import java.util.concurrent.Executors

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
    // 读写系统日历放到后台：在界面线程上做，写完之前页面滑不动。单线程，两次同步一个做完再做下一个
    private val calendarExecutor = Executors.newSingleThreadExecutor()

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
                            syncInBackground(events, rangeStart, rangeEnd, result)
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

    private fun syncInBackground(events: List<Map<String, Any>>, rangeStart: Long, rangeEnd: Long, result: MethodChannel.Result) {
        calendarExecutor.execute {
            try {
                val count = doSyncEvents(events, rangeStart, rangeEnd)
                runOnUiThread { result.success(count) }
            } catch (e: Exception) {
                runOnUiThread { result.error("SYNC_FAILED", e.javaClass.simpleName, null) }
            }
        }
    }

    // 比对和写入用的同一组字段
    private data class CalendarEvent(val title: String, val start: Long, val end: Long, val description: String, val timezone: String)

    // 返回日历里现在应有的条数；没有可写的日历返回 -1
    private fun doSyncEvents(events: List<Map<String, Any>>, rangeStart: Long, rangeEnd: Long): Int {
        val calendarId = getOrCreateCalendarId() ?: return -1
        val tz = TimeZone.getDefault().id

        val wanted = events.mapNotNull { event ->
            val title = event["title"] as? String ?: return@mapNotNull null
            val start = (event["startMs"] as? Number)?.toLong() ?: return@mapNotNull null
            val end = (event["endMs"] as? Number)?.toLong() ?: return@mapNotNull null
            val description = event["description"] as? String ?: ""
            val taskId = event["taskId"] as? String ?: ""
            CalendarEvent(title, start, end, "$description\n[mysecretary:$taskId]", tz)
        }.sortedBy { it.toString() }

        // 本 APP 在这段时间里写过的；删掉了、还等着日历账户同步的不算
        val selection = "${CalendarContract.Events.CALENDAR_ID} = ? AND ${CalendarContract.Events.DTSTART} >= ? AND ${CalendarContract.Events.DTSTART} < ? AND ${CalendarContract.Events.DESCRIPTION} LIKE ?"
        val args = arrayOf(calendarId.toString(), rangeStart.toString(), rangeEnd.toString(), "%[mysecretary:%")
        val ids = mutableListOf<Long>()
        val existing = mutableListOf<CalendarEvent>()
        contentResolver.query(
            CalendarContract.Events.CONTENT_URI,
            arrayOf(
                CalendarContract.Events._ID, CalendarContract.Events.TITLE, CalendarContract.Events.DTSTART,
                CalendarContract.Events.DTEND, CalendarContract.Events.DESCRIPTION, CalendarContract.Events.EVENT_TIMEZONE,
            ),
            "$selection AND ${CalendarContract.Events.DELETED} = 0", args, null
        )?.use { cursor ->
            while (cursor.moveToNext()) {
                ids.add(cursor.getLong(0))
                existing.add(CalendarEvent(cursor.getString(1) ?: "", cursor.getLong(2), cursor.getLong(3), cursor.getString(4) ?: "", cursor.getString(5) ?: ""))
            }
        }
        existing.sortBy { it.toString() }
        // 和要写的一样就不动
        if (existing == wanted) return wanted.size

        val operations = ids.map {
            ContentProviderOperation.newDelete(ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, it)).build()
        } + wanted.map { event ->
            ContentProviderOperation.newInsert(CalendarContract.Events.CONTENT_URI)
                .withValue(CalendarContract.Events.CALENDAR_ID, calendarId)
                .withValue(CalendarContract.Events.TITLE, event.title)
                .withValue(CalendarContract.Events.DESCRIPTION, event.description)
                .withValue(CalendarContract.Events.DTSTART, event.start)
                .withValue(CalendarContract.Events.DTEND, event.end)
                .withValue(CalendarContract.Events.EVENT_TIMEZONE, event.timezone)
                .withValue(CalendarContract.Events.HAS_ALARM, 0)
                .build()
        }
        // 一批太大会被日历存储拒绝。中途失败的，下次比对不一致会整个重写
        operations.chunked(100).forEach { contentResolver.applyBatch(CalendarContract.AUTHORITY, ArrayList(it)) }
        return wanted.size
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
                syncInBackground(events, pendingCalendarRangeStart, pendingCalendarRangeEnd, result)
            } else {
                result.error("PERMISSION_DENIED", "日历权限被拒绝", null)
            }
        }
    }

}
