import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/task_reminder/reminder_preference.dart';
import 'package:mysecretary/services/test_mode.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/reminder_fakes.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeReminderPlatform platform;

  setUp(() {
    SharedPreferences.setMockInitialValues({ReminderPreference.key: true});
    FlutterSecureStorage.setMockInitialValues({});
    platform = FakeReminderPlatform();
  });
  tearDown(() => TestMode.active = false);

  var fetches = 0, syncs = 0, reminders = 0, acks = 0;
  setUp(() => fetches = syncs = reminders = acks = 0);

  CalendarNotifier build() => CalendarNotifier(
        fetchUpcoming: () async {
          fetches++;
          return [makeTask(id: 'a')];
        },
        syncCalendar: (_) async {
          syncs++;
          return true;
        },
        scheduleReminders: (_) async {
          reminders++;
        },
        reportAck: (_, __, ___) async {
          acks++;
        },
        setCompletion: (id, done) async => makeTask(id: id),
      );

  group('CalendarNotifier', () {
    test('普通模式（对照）：syncToday 取任务、写系统日历、排通知、上报', () async {
      expect(await build().syncToday(), 1);
      expect([fetches, syncs, reminders, acks], [1, 1, 1, 1]);
    });

    test('测试模式：syncToday 不取任务、不写系统日历、不排通知、不上报', () async {
      TestMode.active = true;
      expect(await build().syncToday(), 0);
      expect([fetches, syncs, reminders, acks], [0, 0, 0, 0]);
    });

    test('测试模式：refreshReminders 不取任务也不排通知', () async {
      TestMode.active = true;
      await build().refreshReminders();
      expect([fetches, reminders], [0, 0]);
    });

    test('测试模式：勾选完成之后不重排通知', () async {
      TestMode.active = true;
      await build().setTaskCompleted('a', true);
      await Future<void>.delayed(Duration.zero);
      expect([fetches, reminders], [0, 0]);
    });
  });

  group('ReminderStatusNotifier', () {
    ReminderStatusNotifier buildStatus() => ReminderStatusNotifier(
          makeScheduler(platform),
          fetchUpcoming: () async {
            fetches++;
            return [makeTask()];
          },
        );

    test('普通模式（对照）：开启「任务提醒」会取任务并安排通知', () async {
      await buildStatus().enable();
      expect(fetches, 1);
      expect(platform.pending, hasLength(1));
    });

    test('测试模式：开启「任务提醒」不取任务也不安排通知', () async {
      TestMode.active = true;
      await buildStatus().enable();
      expect(fetches, 0);
      expect(platform.pending, isEmpty);
    });
  });
}
