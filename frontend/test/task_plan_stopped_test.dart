import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/calendar/task_detail_page.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart' show AppColors, AppTheme;
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  Future<void> pumpDetail(
    WidgetTester tester,
    Object Function(dynamic) serve, {
    Locale locale = testZh,
  }) async {
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp()..bodyOf = serve);
    await tester.pumpWidget(ProviderScope(
      child: testMaterialApp(
        theme: AppTheme.light,
        home: const TaskDetailPage(taskId: 't1'),
        locale: locale,
      ),
    ));
    await tester.pumpAndSettle();
  }

  Map<String, dynamic> detailWith({bool planStopped = false}) => {
        ...taskToJson(makeTask(id: 't1', level: 3, title: '跑步计划', startTime: null, endTime: null)),
        'ancestors': [],
        'planStopped': planStopped,
      };

  testWidgets('planStopped=false 时不显示提示', (tester) async {
    await pumpDetail(tester, (_) => detailWith(planStopped: false));

    expect(
      find.text('这个目标照着练的计划已停用，不会再往后排。已经排好的照常。'),
      findsNothing,
    );
  });

  testWidgets('planStopped=true 时显示计划停用提示', (tester) async {
    await pumpDetail(tester, (_) => detailWith(planStopped: true));

    expect(
      find.text('这个目标照着练的计划已停用，不会再往后排。已经排好的照常。'),
      findsOneWidget,
    );
  });

  testWidgets('planStopped=true 时提示用提醒色渲染', (tester) async {
    await pumpDetail(tester, (_) => detailWith(planStopped: true));

    final warnColor = AppColors.light.warning;

    final textWidget = tester.widget<Text>(
      find.text('这个目标照着练的计划已停用，不会再往后排。已经排好的照常。'),
    );
    expect(textWidget.style?.color, warnColor);
  });

  testWidgets('planStopped 字段缺失时不显示提示（向后兼容）', (tester) async {
    await pumpDetail(tester, (_) => {
          ...taskToJson(makeTask(id: 't1', level: 3, title: '跑步计划', startTime: null, endTime: null)),
          'ancestors': [],
          // planStopped 字段不在响应里
        });

    expect(
      find.text('这个目标照着练的计划已停用，不会再往后排。已经排好的照常。'),
      findsNothing,
    );
  });

  testWidgets('英文 locale：planStopped=true 时显示英文提示，无汉字', (tester) async {
    await pumpDetail(
      tester,
      (_) => detailWith(planStopped: true),
      locale: testEn,
    );

    expect(
      find.textContaining('The practice plan behind this goal is no longer available'),
      findsOneWidget,
    );
    expectNoCjk(tester, allow: {'跑步计划'});
  });
}
