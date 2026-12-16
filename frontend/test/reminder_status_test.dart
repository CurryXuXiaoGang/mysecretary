import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/task_reminder/reminder_permissions.dart';
import 'package:mysecretary/services/task_reminder/reminder_preference.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/fake_http.dart';
import 'support/reminder_fakes.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeReminderPlatform platform;
  late FakeReminderPermissions permissions;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    platform = FakeReminderPlatform();
    permissions = FakeReminderPermissions();
  });

  ReminderStatusNotifier build({bool supported = true}) => ReminderStatusNotifier(
        makeScheduler(platform, permissions: permissions, supported: supported),
        fetchUpcoming: () async => [makeTask()],
      );

  test('默认关闭：刷新后 supported、权限已授予、未开启', () async {
    final n = build();
    await n.refresh();

    expect(n.state.supported, isTrue);
    expect(n.state.enabled, isFalse);
    expect(n.state.access, NotificationAccess.granted);
    expect(n.state.active, isFalse);
  });

  test('开启：未授权时申请权限，授予后开关打开，并立刻为现有任务安排通知', () async {
    permissions
      ..access = NotificationAccess.denied
      ..requestResult = NotificationAccess.granted;
    final n = build();

    final status = await n.enable();

    expect(permissions.requestCalls, 1);
    expect(status.active, isTrue);
    expect(await const ReminderPreference().isEnabled(), isTrue);
    expect(platform.pending, hasLength(1));
  });

  test('开启：用户在系统弹窗里拒绝，开关保持关闭，不安排通知', () async {
    permissions
      ..access = NotificationAccess.denied
      ..requestResult = NotificationAccess.denied;
    final n = build();

    final status = await n.enable();

    expect(status.enabled, isFalse);
    expect(status.access, NotificationAccess.denied);
    expect(platform.pending, isEmpty);
  });

  test('开启：已选「不再询问」时不再申请，状态里带上 permanentlyDenied', () async {
    permissions.access = NotificationAccess.permanentlyDenied;
    final n = build();

    final status = await n.enable();

    expect(permissions.requestCalls, 0);
    expect(status.enabled, isFalse);
    expect(status.access, NotificationAccess.permanentlyDenied);
  });

  test('关闭：开关置为关闭，待发通知被清掉', () async {
    final n = build();
    await n.enable();
    expect(platform.pending, hasLength(1));

    await n.disable();

    expect(n.state.enabled, isFalse);
    expect(platform.pending, isEmpty);
  });

  test('不支持的平台：状态为 unsupported，也不申请权限', () async {
    final n = build(supported: false);

    final status = await n.enable();

    expect(status.supported, isFalse);
    expect(permissions.requestCalls, 0);
  });

  test('精确闹钟授予后回到前台刷新：待发通知改回精确方式', () async {
    platform.exactAvailable = false;
    final n = build();
    await n.enable();
    expect(platform.pending.values.single.exact, isFalse);

    platform.exactAvailable = true;
    await n.refresh();

    expect(platform.pending.values.single.exact, isTrue);
  });

  test('开启提醒只会拉任务列表，不会写服务端的用户设置', () async {
    final http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
    permissions.access = NotificationAccess.denied;

    await ReminderStatusNotifier(makeScheduler(platform, permissions: permissions)).enable();

    expect(http.requests, isNotEmpty);
    expect(http.requests.every((r) => r.path.endsWith('/tasks/upcoming')), isTrue);
  });
}
