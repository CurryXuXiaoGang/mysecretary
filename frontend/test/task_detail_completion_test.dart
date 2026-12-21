import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/pages/calendar/task_detail_page.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/billing_fakes.dart' show apiError;
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final toggle = find.byKey(const Key('task-completion-toggle'));

  Future<void> pumpDetail(WidgetTester tester, Task task, {Future<Task> Function(String, bool)? setCompletion, Future<List<Task>> Function()? fetchUpcoming}) async {
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp()..body = {...taskToJson(task), 'ancestors': []});
    final notifier = CalendarNotifier(
      fetchUpcoming: fetchUpcoming ?? () async => [],
      syncCalendar: (_) async => false,
      scheduleReminders: (_) async {},
      reportAck: (_, __, ___) async {},
      setCompletion: setCompletion ?? (id, done) async => makeTask(id: id, status: done ? 2 : 1),
    );
    await tester.pumpWidget(ProviderScope(
      overrides: [calendarProvider.overrideWith((ref) => notifier)],
      child: testMaterialApp(theme: AppTheme.light, home: TaskDetailPage(taskId: task.id)),
    ));
    await tester.pumpAndSettle();
  }

  testWidgets('未完成的日级任务：显示「标记为已完成」，点击后立即变成「已完成」，状态一行跟着变', (tester) async {
    await pumpDetail(tester, makeTask(id: 't1'));
    expect(find.descendant(of: toggle, matching: find.text('标记为已完成')), findsOneWidget);
    expect(find.text('未确认'), findsOneWidget);

    await tester.tap(toggle);
    await tester.pumpAndSettle();

    expect(find.descendant(of: toggle, matching: find.text('已完成')), findsOneWidget);
    expect(find.text('未确认'), findsNothing);
  });

  testWidgets('已完成的日级任务：显示「已完成」，点击后取消勾选', (tester) async {
    await pumpDetail(tester, makeTask(id: 't1', status: 2));
    expect(find.descendant(of: toggle, matching: find.text('已完成')), findsOneWidget);

    await tester.tap(toggle);
    await tester.pumpAndSettle();

    expect(find.descendant(of: toggle, matching: find.text('标记为已完成')), findsOneWidget);
  });

  testWidgets('月任务：没有勾选行', (tester) async {
    await pumpDetail(tester, makeTask(id: 'm1', level: 2, startTime: null, endTime: null));
    expect(toggle, findsNothing);
  });

  testWidgets('已取消的日级任务：没有勾选行', (tester) async {
    await pumpDetail(tester, makeTask(id: 't1', status: 3));
    expect(toggle, findsNothing);
  });

  testWidgets('接口失败：勾选行回到点击之前，并提示失败原因', (tester) async {
    await pumpDetail(tester, makeTask(id: 't1'), setCompletion: (_, __) async => throw apiError(400, {'message': '该任务不能勾选完成'}));

    await tester.tap(toggle);
    await tester.pumpAndSettle();

    expect(find.descendant(of: toggle, matching: find.text('标记为已完成')), findsOneWidget);
    expect(find.text('该任务不能勾选完成'), findsOneWidget);
  });

  testWidgets('通知重排还没结束时可以再次点击：勾选之后立即能取消勾选', (tester) async {
    final gate = Completer<List<Task>>();
    final calls = <bool>[];
    await pumpDetail(
      tester,
      makeTask(id: 't1'),
      fetchUpcoming: () => gate.future,
      setCompletion: (id, done) async {
        calls.add(done);
        return makeTask(id: id, status: done ? 2 : 1);
      },
    );

    await tester.tap(toggle);
    await tester.pumpAndSettle();
    expect(find.descendant(of: toggle, matching: find.text('已完成')), findsOneWidget);

    await tester.tap(toggle);
    await tester.pumpAndSettle();

    expect(find.descendant(of: toggle, matching: find.text('标记为已完成')), findsOneWidget);
    expect(calls, [true, false]);
  });

  testWidgets('断网时勾选：勾选行回到点击之前，并提示网络连接失败', (tester) async {
    await pumpDetail(
      tester,
      makeTask(id: 't1'),
      setCompletion: (_, __) async => throw DioException.connectionError(requestOptions: RequestOptions(path: '/tasks/t1/completion'), reason: 'offline'),
    );

    await tester.tap(toggle);
    await tester.pumpAndSettle();

    expect(find.descendant(of: toggle, matching: find.text('标记为已完成')), findsOneWidget);
    expect(find.text('网络连接失败，请检查网络后重试'), findsOneWidget);
  });

  testWidgets('页面底部不再有「请通过聊天告知助手」的提示，改成聊天输入条', (tester) async {
    await pumpDetail(tester, makeTask(id: 't1'));
    expect(find.text('时间、标题等修改请通过聊天告知助手'), findsNothing);
    expect(find.byKey(const Key('chat-input')), findsOneWidget);
  });
}
