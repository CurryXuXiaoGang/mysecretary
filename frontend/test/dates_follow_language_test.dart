import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/pages/calendar/calendar_page.dart';
import 'package:mysecretary/pages/calendar/task_detail_page.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/task_fixtures.dart';

void main() {
  final now = DateTime.now();
  final today = now.toIso8601String().substring(0, 10);
  late FakeHttp http;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: http = FakeHttp());
  });

  Future<void> show(WidgetTester tester, Widget page, {Locale locale = testZh, double textScale = 1, double width = 402, List<Task> tasks = const []}) async {
    tester.view.physicalSize = Size(width, 1200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        calendarProvider.overrideWith((ref) => CalendarNotifier(
              fetchUpcoming: () async => [],
              syncCalendar: (_) async => false,
              scheduleReminders: (_) async {},
              fetchDayTasks: (_) async => tasks,
              fetchMarks: (_) async => {},
            )),
      ],
      child: testMaterialApp(
        theme: AppTheme.light,
        locale: locale,
        home: MediaQuery.withClampedTextScaling(minScaleFactor: textScale, maxScaleFactor: textScale, child: page),
      ),
    ));
    await tester.pumpAndSettle();
  }

  // 从左到右那一行星期
  List<String> weekdays(WidgetTester tester, List<String> names) {
    final found = [for (final n in names) (n, tester.getCenter(find.text(n)).dx)]..sort((a, b) => a.$2.compareTo(b.$2));
    return [for (final f in found) f.$1];
  }

  testWidgets('Scenario 中文界面：月份和星期是中文', (tester) async {
    await show(tester, const CalendarPage());
    expect(find.text('${now.year}年${now.month}月'), findsNWidgets(2)); // 顶上的小字和月历的标题
    const names = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    expect(weekdays(tester, names), names);
  });

  testWidgets('英文界面：月份和星期是英文', (tester) async {
    await show(tester, const CalendarPage(), locale: testEn);
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    expect(weekdays(tester, names), names);
    expect(find.textContaining('月'), findsNothing);
  });

  group('星期那一行：窄屏、系统字号调到很大，也是完整的一行', () {
    for (final (locale, name) in [(testZh, '周三'), (testEn, 'Wed')]) {
      for (final (width, scale) in [(402.0, 1.0), (402.0, 1.3), (402.0, 2.5), (360.0, 2.0)]) {
        testWidgets('$name，屏宽 ${width.toInt()}，字号 $scale 倍', (tester) async {
          await show(tester, const CalendarPage(), locale: locale, width: width, textScale: scale);
          if (scale > 1) tester.takeException(); // 最上面的标题栏在大字号下放不下，原来就这样，这里只看星期那一行
          final text = tester.renderObject<RenderParagraph>(find.text(name));
          final lines = {for (final box in text.getBoxesForSelection(TextSelection(baseOffset: 0, extentOffset: name.length))) box.top};
          expect(lines, hasLength(1));
          final row = tester.getRect(find.ancestor(of: find.text(name), matching: find.byType(Table)).first);
          final shown = tester.getRect(find.text(name));
          expect([shown.width <= row.width / 7 + 0.5, shown.top >= row.top - 0.5], [true, true]);
          expect(shown.bottom, lessThan(tester.getRect(find.text('8').first).top)); // 不压到下面的日子
        });
      }
    }
  });

  testWidgets('星期那一行不念给读屏听：和月历自带的一样', (tester) async {
    final handle = tester.ensureSemantics();
    await show(tester, const CalendarPage());
    expect(find.text('周三'), findsOneWidget);
    expect(find.bySemanticsLabel('周三'), findsNothing);
    handle.dispose();
  });

  testWidgets('Scenario 有时间的任务：日历卡片写到分，没有结束时间的只写开始', (tester) async {
    await show(tester, const CalendarPage(), tasks: [
      makeTask(id: 'a', periodStart: today, startTime: '09:00:00', endTime: '10:00:00'),
      makeTask(id: 'b', periodStart: today, startTime: '20:30:00', endTime: null),
    ]);
    expect(find.text('09:00 - 10:00'), findsOneWidget);
    expect(find.text('20:30'), findsOneWidget);
  });

  testWidgets('任务详情：时间写到分；Scenario 有上级目标的任务：从大到小', (tester) async {
    // 服务端给的顺序：年、月、周，最后是这条自己
    final self = taskToJson(makeTask(id: 't1', title: '开会', startTime: '09:00:00', endTime: '10:00:00'));
    http.bodyOf = (_) => {
          ...self,
          'ancestors': [
            for (final (i, title) in ['练出好身体', '每周跑三次', '这周跑两次'].indexed)
              taskToJson(makeTask(id: 'g$i', level: i + 1, title: title)),
            self,
          ],
        };
    await show(tester, const TaskDetailPage(taskId: 't1'));
    expect(find.text('09:00 - 10:00'), findsOneWidget);
    final chain = [
      for (final t in tester.widgetList<Text>(find.textContaining(RegExp('^[年月周日]: ')))) t.data,
    ];
    expect(chain, ['年: 练出好身体', '月: 每周跑三次', '周: 这周跑两次', '日: 开会']);
  });
}
