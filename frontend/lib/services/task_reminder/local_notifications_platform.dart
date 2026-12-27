import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:timezone/timezone.dart' as tz;
import '../../l10n/app_language.dart';
import 'reminder_platform.dart';

class LocalNotificationsPlatform implements ReminderPlatform {
  static const _taskChannel = 'task_reminder';
  static const _pluginChannel = 'plugin_reminder';
  static const _smallIcon = 'ic_stat_task';

  late final FlutterLocalNotificationsPlugin _plugin = FlutterLocalNotificationsPlugin();

  static const _iosPendingLimit = 64;

  @override
  int? get pendingLimit => defaultTargetPlatform == TargetPlatform.iOS ? _iosPendingLimit : null;

  AndroidFlutterLocalNotificationsPlugin? get _android =>
      _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();

  @override
  Future<void> init({required void Function(String payload) onTap}) async {
    await _plugin.initialize(
      const InitializationSettings(
        android: AndroidInitializationSettings(_smallIcon),
        // 权限由开关和引导页统一申请，初始化时不弹窗
        iOS: DarwinInitializationSettings(
          requestAlertPermission: false,
          requestBadgePermission: false,
          requestSoundPermission: false,
        ),
      ),
      onDidReceiveNotificationResponse: (response) {
        final payload = response.payload;
        if (payload != null && payload.isNotEmpty) onTap(payload);
      },
    );
    final l = currentL10n();
    await updateChannelNames(tasks: l.reminderChannelName, plugins: l.pluginReminderChannelName);
  }

  @override
  Future<String?> launchPayload() async {
    final details = await _plugin.getNotificationAppLaunchDetails();
    if (details == null || !details.didNotificationLaunchApp) return null;
    return details.notificationResponse?.payload;
  }

  @override
  Future<bool> canScheduleExact() async {
    final android = _android;
    if (android == null) return true; // iOS 没有精确闹钟的概念，总是按开始时刻发
    return await android.canScheduleExactNotifications() ?? false;
  }

  @override
  Future<Map<int, String>> pendingPayloads() async =>
      {for (final request in await _plugin.pendingNotificationRequests()) request.id: request.payload ?? ''};

  NotificationDetails _details(String channel, String channelName, {String? body}) => NotificationDetails(
        android: AndroidNotificationDetails(
          channel,
          channelName,
          importance: Importance.high,
          priority: Priority.high,
          icon: _smallIcon,
          styleInformation: body == null ? null : BigTextStyleInformation(body), // 几行的话，展开能看全
        ),
        iOS: const DarwinNotificationDetails(
          presentAlert: true,
          presentBanner: true,
          presentList: true,
          presentSound: true,
        ),
      );

  AndroidScheduleMode _mode(bool exact) =>
      exact ? AndroidScheduleMode.exactAllowWhileIdle : AndroidScheduleMode.inexactAllowWhileIdle;

  @override
  Future<void> schedule({
    required int id,
    required String title,
    required DateTime at,
    required String taskId,
    required bool exact,
  }) {
    return _plugin.zonedSchedule(
      id,
      title,
      null,
      tz.TZDateTime.fromMillisecondsSinceEpoch(tz.UTC, at.millisecondsSinceEpoch),
      _details(_taskChannel, currentL10n().reminderChannelName),
      androidScheduleMode: _mode(exact),
      uiLocalNotificationDateInterpretation: UILocalNotificationDateInterpretation.absoluteTime,
      payload: taskId,
    );
  }

  @override
  Future<void> repeat({
    required int id,
    required String title,
    required String body,
    required String payload,
    required DateTime first,
    required bool weekly,
    required String timezone,
    required bool exact,
  }) {
    // 系统按时区的名字重复，夏令时也由它管；偏移只用来写出第一次的时刻，不必为它装时区数据库
    final zone = tz.Location(timezone, [tz.minTime], [0], [
      tz.TimeZone(first.timeZoneOffset.inMilliseconds, isDst: false, abbreviation: timezone),
    ]);
    return _plugin.zonedSchedule(
      id,
      title,
      body,
      tz.TZDateTime.from(first, zone),
      _details(_pluginChannel, currentL10n().pluginReminderChannelName, body: body),
      androidScheduleMode: _mode(exact),
      uiLocalNotificationDateInterpretation: UILocalNotificationDateInterpretation.absoluteTime,
      payload: payload,
      matchDateTimeComponents: weekly ? DateTimeComponents.dayOfWeekAndTime : DateTimeComponents.time,
    );
  }

  @override
  Future<void> cancel(int id) => _plugin.cancel(id);

  @override
  Future<void> cancelAllIncludingShown() => _plugin.cancelAll();

  @override
  Future<void> updateChannelNames({required String tasks, required String plugins}) async {
    for (final (id, name) in [(_taskChannel, tasks), (_pluginChannel, plugins)]) {
      await _android?.createNotificationChannel(AndroidNotificationChannel(id, name, importance: Importance.high));
    }
  }
}
