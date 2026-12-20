import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:timezone/timezone.dart' as tz;
import '../../l10n/app_language.dart';
import 'reminder_platform.dart';

class LocalNotificationsPlatform implements ReminderPlatform {
  static const channelId = 'task_reminder';
  static const _smallIcon = 'ic_stat_task';

  late final FlutterLocalNotificationsPlugin _plugin = FlutterLocalNotificationsPlugin();

  AndroidFlutterLocalNotificationsPlugin? get _android =>
      _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();

  @override
  Future<void> init({required void Function(String taskId) onTap}) async {
    await _plugin.initialize(
      const InitializationSettings(android: AndroidInitializationSettings(_smallIcon)),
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
  Future<bool> canScheduleExact() async => await _android?.canScheduleExactNotifications() ?? false;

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
