import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/calendar_permission.dart';
import 'package:permission_handler/permission_handler.dart';

void main() {
  test('申请的是读和写：同步要先读出以前写过的事件', () {
    expect(calendarPermission, Permission.calendarFullAccess);
  });

  test('安卓写系统日历之前，读和写两项都查', () {
    final kotlin = File('android/app/src/main/kotlin/com/curryxu/mysecretary/MainActivity.kt').readAsStringSync();
    expect(kotlin, contains('CALENDAR_PERMISSIONS = arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)'));
    expect(RegExp(r'checkSelfPermission\(this, (\w[\w.]*)\)').allMatches(kotlin).map((m) => m[1]), ['it']);
  });

  test('说了别弹的（从后台切回来）：没给权限就直接说没给，两边都不申请', () {
    final kotlin = File('android/app/src/main/kotlin/com/curryxu/mysecretary/MainActivity.kt').readAsStringSync();
    final swift = File('ios/Runner/AppDelegate.swift').readAsStringSync();
    expect(kotlin, matches(RegExp(r'if \(call\.argument<Boolean>\("ask"\) == false\) \{\s+result\.error\("PERMISSION_DENIED"')));
    expect(kotlin.indexOf('"ask"'), lessThan(kotlin.indexOf('ActivityCompat.requestPermissions')));
    expect(RegExp(r'request(FullAccessToEvents|Access)').allMatches(swift), hasLength(2));
    expect(RegExp(r'default:\s+guard ask else \{ return completion\(false\) \}\s+store\.request').allMatches(swift), hasLength(2));
  });
}
