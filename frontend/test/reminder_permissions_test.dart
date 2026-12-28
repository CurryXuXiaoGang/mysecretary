import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/task_reminder/reminder_permissions.dart';

/// 权限库和手机之间的通道；数字是它的约定：通知是 17，0 拒绝、1 允许、4 不再询问
const _channel = MethodChannel('flutter.baseflow.com/permissions/methods');
const _denied = 0, _granted = 1, _never = 4;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final asked = <String>[];

  /// 点「去开启」之后手机收到了什么
  Future<List<String>> tap({
    required TargetPlatform os,
    required int before,
    int after = _denied,
    bool saidNo = false,
  }) async {
    debugDefaultTargetPlatformOverride = os;
    asked.clear();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_channel, (call) async {
      switch (call.method) {
        case 'checkPermissionStatus':
          return before;
        case 'requestPermissions':
          asked.add('申请');
          return {17: after};
        case 'shouldShowRequestPermissionRationale':
          return saidNo;
        case 'openAppSettings':
          asked.add('打开系统设置');
          return true;
      }
      return null;
    });
    await const DevicePermissions().allowNotification();
    return [...asked];
  }

  tearDown(() {
    debugDefaultTargetPlatformOverride = null;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_channel, null);
  });

  test('已经允许：什么都不做', () async {
    expect(await tap(os: TargetPlatform.android, before: _granted), isEmpty);
  });

  test('还能弹窗：只申请，用户在弹窗里说不，不再打开系统设置', () async {
    expect(await tap(os: TargetPlatform.android, before: _denied, after: _granted), ['申请']);
    expect(await tap(os: TargetPlatform.android, before: _denied, saidNo: true), ['申请']);
    expect(await tap(os: TargetPlatform.android, before: _denied, after: _never), ['申请']);
    expect(await tap(os: TargetPlatform.iOS, before: _denied, after: _never), ['申请']);
  });

  test('系统不会再弹窗：直接打开系统设置', () async {
    expect(await tap(os: TargetPlatform.android, before: _never), ['打开系统设置']);
    expect(await tap(os: TargetPlatform.iOS, before: _never), ['打开系统设置']);
  });

  test('申请了但系统没有弹窗（Android 12 及以下）：打开系统设置，不能点了没反应', () async {
    expect(await tap(os: TargetPlatform.android, before: _denied), ['申请', '打开系统设置']);
  });
}
