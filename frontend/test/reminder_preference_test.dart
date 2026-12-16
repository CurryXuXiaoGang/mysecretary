import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/task_reminder/reminder_preference.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/fake_http.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
  });

  test('默认关闭', () async {
    expect(await const ReminderPreference().isEnabled(), isFalse);
  });

  test('设置后能读回，并写在固定的键下', () async {
    await const ReminderPreference().setEnabled(true);

    expect(await const ReminderPreference().isEnabled(), isTrue);
    expect((await SharedPreferences.getInstance()).getBool('task_reminder_enabled'), isTrue);
  });

  test('读写开关不触发任何服务端请求', () async {
    final http = FakeHttp();
    ApiService().init(httpClientAdapter: http);

    await const ReminderPreference().setEnabled(true);
    await const ReminderPreference().isEnabled();
    await const ReminderPreference().setEnabled(false);

    expect(http.requests, isEmpty);
  });
}
