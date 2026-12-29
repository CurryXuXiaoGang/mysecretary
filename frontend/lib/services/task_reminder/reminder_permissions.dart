import 'package:permission_handler/permission_handler.dart';
import '../analytics/usage.dart';

enum NotificationAccess { granted, denied, permanentlyDenied }

abstract class ReminderPermissions {
  Future<NotificationAccess> notificationAccess();
  Future<NotificationAccess> requestNotification();
  /// 用户点了「去开启」：能弹窗就弹，系统不再弹的打开系统设置
  Future<void> allowNotification();
  Future<void> openNotificationSettings();
  Future<void> openExactAlarmSettings();
}

class DevicePermissions implements ReminderPermissions {
  const DevicePermissions();

  NotificationAccess _map(PermissionStatus status) {
    if (status.isGranted) return NotificationAccess.granted;
    if (status.isPermanentlyDenied) return NotificationAccess.permanentlyDenied;
    return NotificationAccess.denied;
  }

  @override
  Future<NotificationAccess> notificationAccess() async => _map(await Permission.notification.status);

  Future<PermissionStatus> _request() async {
    final status = await Permission.notification.request();
    Usage.permission('notification', status.isGranted);
    return status;
  }

  @override
  Future<NotificationAccess> requestNotification() async => _map(await _request());

  @override
  Future<void> allowNotification() async {
    const permission = Permission.notification;
    final before = await permission.status;
    if (before.isGranted) return;
    if (!before.isPermanentlyDenied) {
      final after = await _request();
      // 说了「不」的不再追着打开设置。Android 12 及以下没有这个弹窗，申请了还是「拒绝」，也看不出说过「不」。
      // Android 13 起，用户不选就关掉弹窗时也会接着打开设置（分不清）；用户点的本来就是「去开启」，可以接受
      if (after.isGranted || after.isPermanentlyDenied || await permission.shouldShowRequestRationale) return;
    }
    await openAppSettings();
  }

  @override
  Future<void> openNotificationSettings() async {
    await openAppSettings();
  }

  @override
  Future<void> openExactAlarmSettings() async {
    await Permission.scheduleExactAlarm.request();
  }
}
