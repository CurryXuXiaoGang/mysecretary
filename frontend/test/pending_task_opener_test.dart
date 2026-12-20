import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/widgets/pending_task_opener.dart';
import 'support/l10n_host.dart';

Future<void> pumpApp(WidgetTester tester, ProviderContainer container) async {
  final router = GoRouter(routes: [
    GoRoute(path: '/', builder: (_, __) => const Text('首页')),
    GoRoute(path: '/task/:id', builder: (_, state) => Text('详情 ${state.pathParameters['id']}')),
  ]);
  await tester.pumpWidget(UncontrolledProviderScope(
    container: container,
    child: testMaterialAppRouter(
      routerConfig: router,
      builder: (context, child) => PendingTaskOpener(router: router, child: child ?? const SizedBox.shrink()),
    ),
  ));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('App 运行时点击通知，打开对应任务的详情页并清掉待打开标记', (tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);
    await pumpApp(tester, container);
    expect(find.text('首页'), findsOneWidget);

    container.read(pendingTaskOpenProvider.notifier).state = 'abc';
    await tester.pumpAndSettle();

    expect(find.text('详情 abc'), findsOneWidget);
    expect(container.read(pendingTaskOpenProvider), isNull);
  });

  testWidgets('冷启动：启动前就记下的任务编号，第一帧之后打开详情页', (tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);
    container.read(pendingTaskOpenProvider.notifier).state = 'cold';

    await pumpApp(tester, container);

    expect(find.text('详情 cold'), findsOneWidget);
  });
}
