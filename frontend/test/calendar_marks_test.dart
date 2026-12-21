import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final day = DateTime(2026, 12, 22);

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
  });

  CalendarNotifier build({
    required Future<Map<String, int>> Function(String month) fetchMarks,
    Future<List<Task>> Function(String date)? fetchDayTasks,
  }) =>
      CalendarNotifier(
        fetchUpcoming: () async => [],
        syncCalendar: (_) async => false,
        scheduleReminders: (_) async {},
        reportAck: (_, __, ___) async {},
        fetchDayTasks: fetchDayTasks ?? (_) async => [],
        fetchMarks: fetchMarks,
      );

  test('加载某个月的圆点：先清掉这个月的旧值再合并，别的月份不动', () async {
    var serverMarks = <String, int>{'2026-12-21': 1, '2026-12-22': 2};
    final n = build(fetchMarks: (month) async => month == '2026-12' ? serverMarks : {'2027-01-03': 1});
    await n.loadMonthMarks(month: day);
    await n.loadMonthMarks(month: DateTime(2027, 1, 1));
    expect(n.state.calendarMarks, {'2026-12-21': 1, '2026-12-22': 2, '2027-01-03': 1});

    serverMarks = {'2026-12-22': 2}; // 21 号的最后一条任务被删了，服务端不再返回这一天
    await n.loadMonthMarks(month: day);

    expect(n.state.calendarMarks, {'2026-12-22': 2, '2027-01-03': 1});
  });

  test('refreshSelectedDay：重取选中日期的列表和这个月的圆点', () async {
    var tasks = [makeTask(id: 'a', periodStart: '2026-12-22'), makeTask(id: 'b', periodStart: '2026-12-22')];
    var marks = <String, int>{'2026-12-22': 2};
    final n = build(fetchMarks: (_) async => marks, fetchDayTasks: (_) async => tasks);
    await n.selectDate(day);
    await n.loadMonthMarks();

    tasks = [makeTask(id: 'b', periodStart: '2026-12-22')];
    marks = {'2026-12-22': 1};
    await n.refreshSelectedDay();

    expect(n.state.selectedDateTasks.map((t) => t.id), ['b']);
    expect(n.state.calendarMarks['2026-12-22'], 1);
  });

  test('refreshSelectedDay 可以指定要刷新圆点的月份（页面上翻到别的月时）', () async {
    final requested = <String>[];
    final n = build(fetchMarks: (month) async {
      requested.add(month);
      return {};
    });
    await n.selectDate(day);

    await n.refreshSelectedDay(marksMonth: DateTime(2027, 1, 1));

    expect(requested, ['2027-01']);
  });

  test('refreshSelectedDay 失败：保留刷新前的列表和圆点，不抛错', () async {
    var fail = false;
    final n = build(
      fetchMarks: (_) async => fail ? throw Exception('offline') : {'2026-12-22': 1},
      fetchDayTasks: (_) async => fail ? throw Exception('offline') : [makeTask(id: 'a', periodStart: '2026-12-22')],
    );
    await n.selectDate(day);
    await n.loadMonthMarks();

    fail = true;
    await n.refreshSelectedDay();

    expect(n.state.selectedDateTasks.map((t) => t.id), ['a']);
    expect(n.state.calendarMarks['2026-12-22'], 1);
  });
}
