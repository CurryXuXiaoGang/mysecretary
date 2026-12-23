import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:timezone/timezone.dart' as tz;
import '../../l10n/app_language.dart';
import 'reminder_platform.dart';

class LocalNotificationsPlatform implements ReminderPlatform {
  static const channelId = 'task_reminder';
  static const _smallIcon = 'ic_stat_task';

  late final FlutterLocalNotificationsPlugin _plugin = FlutterLocalNotificationsPlugin();

  static const _iosPendingLimit = 64;

  @override
  int? get pendingLimit => defaultTargetPlatform == TargetPlatform.iOS ? _iosPendingLimit : null;

  AndroidFlutterLocalNotificationsPlugin? get _android =>
      _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();

  @override
  Future<void> init({required void Function(String taskId) onTap}) async {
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
        final taskId = response.payload;
        if (taskId != null && taskId.isNotEmpty) onTap(taskId);
      },
    );
    await _android?.createNotificationChannel(
      AndroidNotificationChannel(channelId, currentL10n().reminderChannelName, importance: Importance.high),
    );
  }

  @override
  Future<String?> launchTaskId() async {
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
  Future<List<int>> pendingIds() async =>
      (await _plugin.pendingNotificationRequests()).map((request) => request.id).toList();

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
      NotificationDetails(
        android: AndroidNotificationDetails(
          channelId,
          currentL10n().reminderChannelName,
          importance: Importance.high,
          priority: Priority.high,
          icon: _smallIcon,
        ),
        iOS: DarwinNotificationDetails(
          presentAlert: true,
          presentBanner: true,
          presentList: true,
          presentSound: true,
        ),
      ),
      androidScheduleMode: exact ? AndroidScheduleMode.exactAllowWhileIdle : AndroidScheduleMode.inexactAllowWhileIdle,
      uiLocalNotificationDateInterpretation: UILocalNotificationDateInterpretation.absoluteTime,
      payload: taskId,
    );
  }

  @override
  Future<void> cancel(int id) => _plugin.cancel(id);

  @override
  Future<void> cancelAllIncludingShown() => _plugin.cancelAll();

  @override
  Future<void> updateChannelName(String name) async {
    await _android?.createNotificationChannel(
      AndroidNotificationChannel(channelId, name, importance: Importance.high),
    );
  }
}
