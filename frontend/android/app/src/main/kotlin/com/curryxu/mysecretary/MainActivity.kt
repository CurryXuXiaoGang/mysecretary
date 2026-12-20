package com.curryxu.mysecretary

import android.Manifest
import android.app.Activity
import android.content.ContentUris
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.CalendarContract
import android.speech.RecognizerIntent
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.util.TimeZone

class MainActivity : FlutterActivity() {
    private val SPEECH_CHANNEL = "com.example.mysecretary/speech"
    private val CALENDAR_CHANNEL = "com.example.mysecretary/calendar"
    private val SPEECH_REQUEST = 100
    private val CALENDAR_PERMISSION_REQUEST = 101

    private var pendingSpeechResult: MethodChannel.Result? = null
    private var pendingCalendarResult: MethodChannel.Result? = null
    private var pendingCalendarEvents: List<Map<String, Any>>? = null
    // 等授权期间要记住这次同步的时间窗口，授权后才能只清理窗口内的旧事件
    private var pendingCalendarRangeStart: Long = 0L
    private var pendingCalendarRangeEnd: Long = 0L

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        // Speech channel
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, SPEECH_CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "getTimezone" -> result.success(TimeZone.getDefault().id)
                    "startSpeech" -> {
                        pendingSpeechResult = result
                        val locale = call.argument<String>("locale") ?: "zh-CN"
                        val prompt = call.argument<String>("prompt") ?: ""
                        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                            putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale)
                            putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, locale)
                            putExtra(RecognizerIntent.EXTRA_PROMPT, prompt)
                            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                        }
                        try {
                            startActivityForResult(intent, SPEECH_REQUEST)
                        } catch (e: Exception) {
                            pendingSpeechResult = null
                            result.error("UNAVAILABLE", "语音识别不可用: ${e.message}", null)
                        }
                    }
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

                        if (ContextCompat.checkSelfPermission(this, Manifest.permission.WRITE_CALENDAR)
                            != PackageManager.PERMISSION_GRANTED) {
                            pendingCalendarResult = result
                            pendingCalendarEvents = events
                            pendingCalendarRangeStart = rangeStart
                            pendingCalendarRangeEnd = rangeEnd
                            ActivityCompat.requestPermissions(
                                this,
                                arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR),
                                CALENDAR_PERMISSION_REQUEST
                            )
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

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == SPEECH_REQUEST) {
            val result = pendingSpeechResult ?: return
            pendingSpeechResult = null
            if (resultCode == Activity.RESULT_OK && data != null) {
                val matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
                result.success(matches?.firstOrNull() ?: "")
            } else {
                result.success("")
            }
        }
    }
}
