import 'package:permission_handler/permission_handler.dart';

enum NotificationAccess { granted, denied, permanentlyDenied }

abstract class ReminderPermissions {
  Future<NotificationAccess> notificationAccess();
  Future<NotificationAccess> requestNotification();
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

  @override
  Future<NotificationAccess> requestNotification() async => _map(await Permission.notification.request());

  @override
  Future<void> openNotificationSettings() async {
    await openAppSettings();
  }

  @override
  Future<void> openExactAlarmSettings() async {
    await Permission.scheduleExactAlarm.request();
  }
}
