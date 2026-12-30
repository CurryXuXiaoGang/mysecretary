import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  var scheduled = 0;

  CalendarNotifier build() => CalendarNotifier(
        fetchUpcoming: () async => [makeTask()],
        syncCalendar: (_) async => true,
        scheduleReminders: (_) async {
          scheduled++;
        },
        reportAck: (_, __, ___) async {},
        fetchDayTasks: (_) async => [],
      );

  setUp(() => scheduled = 0);

  test('聊天页打开：syncTodayIfNeeded 触发一次调度', () async {
    await build().syncTodayIfNeeded();
    expect(scheduled, 1);
  });

  test('每条 AI 回复结束：onMessageDone 触发一次调度', () async {
    final container = ProviderContainer(overrides: [calendarProvider.overrideWith((ref) => build())]);
    addTearDown(container.dispose);

    await container.read(chatProvider.notifier).onMessageDone!(ask: true);

    expect(scheduled, 1);
  });

  test('日历页初始化：init 触发一次调度', () async {
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
    final notifier = CalendarNotifier(
      syncCalendar: (_) async => true,
      scheduleReminders: (_) async {
        scheduled++;
      },
      reportAck: (_, __, ___) async {},
    );

    await notifier.init();

    expect(scheduled, 1);
  });
}
