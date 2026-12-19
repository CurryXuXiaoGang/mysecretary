import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/calendar/task_detail_page.dart';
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

  testWidgets('服务端说任务已不存在（200 + error）：显示「任务不存在」，不崩溃', (tester) async {
    await pumpDetail(tester, (_) => {'error': '任务不存在'});

    expect(tester.takeException(), isNull);
    expect(find.text('任务不存在'), findsOneWidget);
    expect(find.text('重试'), findsNothing);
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
