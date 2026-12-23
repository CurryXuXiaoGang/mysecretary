import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/calendar_permission.dart';
import 'package:permission_handler/permission_handler.dart';

void main() {
  test('iOS 申请日历完整访问，不申请仅添加', () {
    expect(calendarPermissionFor(TargetPlatform.iOS), Permission.calendarFullAccess);
  });

  test('Android 仍然申请写日历权限', () {
    expect(calendarPermissionFor(TargetPlatform.android), Permission.calendarWriteOnly);
  });
}
