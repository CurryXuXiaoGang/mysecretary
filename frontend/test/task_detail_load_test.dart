import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/calendar/task_detail_page.dart';
import 'package:mysecretary/providers/app_return_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  Future<void> pumpDetail(WidgetTester tester, Object Function(RequestOptions) serve, {Locale locale = testZh}) async {
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp()..bodyOf = serve);
    await tester.pumpWidget(ProviderScope(
      child: testMaterialApp(theme: AppTheme.light, home: const TaskDetailPage(taskId: 't1'), locale: locale),
    ));
    await tester.pumpAndSettle();
  }

  Object offline(RequestOptions o) => throw DioException.connectionError(requestOptions: o, reason: 'offline');

  testWidgets('断网时取不回详情：提示网络连接失败并可重试，不说「任务不存在」', (tester) async {
    await pumpDetail(tester, offline);

    expect(find.text('网络连接失败，请检查网络后重试'), findsOneWidget);
    expect(find.text('重试'), findsOneWidget);
    expect(find.text('任务不存在'), findsNothing);
  });

  testWidgets('点重试：网络恢复后显示任务详情', (tester) async {
    var online = false;
    await pumpDetail(tester, (o) {
      if (!online) return offline(o);
      return {...taskToJson(makeTask(id: 't1', title: '开会')), 'ancestors': []};
    });
    expect(find.text('重试'), findsOneWidget);

    online = true;
    await tester.tap(find.text('重试'));
    await tester.pumpAndSettle();

    expect(find.text('开会'), findsOneWidget);
    expect(find.text('重试'), findsNothing);
  });

  testWidgets('打开时取得慢，切走再切回来的那次先到：晚到的旧内容、晚到的失败都不用', (tester) async {
    for (final fails in [false, true]) {
      final slow = Completer<void>();
      var asked = 0;
      FlutterSecureStorage.setMockInitialValues({});
      ApiService().init(httpClientAdapter: FakeHttp()
        ..beforeFetch = (o) async {
          o.extra['n'] = ++asked;
          if (asked > 1) return;
          await slow.future;
          if (fails) offline(o);
        }
        ..bodyOf = (o) => {...taskToJson(makeTask(id: 't1', title: o.extra['n'] == 1 ? '旧的名字' : '新的名字')), 'ancestors': []});
      await tester.pumpWidget(ProviderScope(
        key: UniqueKey(),
        child: testMaterialApp(theme: AppTheme.light, home: const TaskDetailPage(taskId: 't1')),
      ));
      await tester.pump();
      ProviderScope.containerOf(tester.element(find.byType(TaskDetailPage))).read(appReturnsProvider.notifier).state++;
      await tester.pumpAndSettle();
      expect(find.text('新的名字'), findsOneWidget);
      slow.complete();
      await tester.pumpAndSettle();
      expect(find.text('新的名字'), findsOneWidget, reason: '晚到的${fails ? '失败' : '旧内容'}');
    }
  });

  testWidgets('服务端说任务已不存在（200 + error）：显示「任务不存在」，不崩溃', (tester) async {
    await pumpDetail(tester, (_) => {'error': '任务不存在'});

    expect(tester.takeException(), isNull);
    expect(find.text('任务不存在'), findsOneWidget);
    expect(find.text('重试'), findsNothing);
  });

  testWidgets('打开没做到的目标：状态一行写没做到和原因', (tester) async {
    final goal = makeTask(id: 't1', level: 2, title: '跑步', startTime: null, endTime: null, status: 4, outcomeNote: '加班太多');
    await pumpDetail(tester, (_) => {...taskToJson(goal), 'ancestors': []});

    expect(find.text('没做到 · 加班太多'), findsOneWidget);
  });

  testWidgets('原因写满 200 字，窄屏两倍字号：折行显示，不溢出', (tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1;
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.view.reset);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    final note = '加班太多' * 50;
    final goal = makeTask(id: 't1', level: 2, title: '跑步', startTime: null, endTime: null, status: 4, outcomeNote: note);
    await pumpDetail(tester, (_) => {...taskToJson(goal), 'ancestors': []});

    expect(tester.takeException(), isNull);
    final value = tester.getRect(find.text('没做到 · $note'));
    expect(value.right, lessThanOrEqualTo(320));
    expect(value.height, greaterThan(100));
  });

  testWidgets('英文渲染：任务详情页无汉字（任务标题除外）', (tester) async {
    await pumpDetail(
      tester,
      (_) => {...taskToJson(makeTask(id: 't1', title: '开会')), 'ancestors': []},
      locale: testEn,
    );

    expectNoCjk(tester, allow: {'开会'});
  });
}
