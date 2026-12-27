import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/widgets/pending_task_opener.dart';
import 'support/l10n_host.dart';

final formText = TextEditingController();

Future<GoRouter> pumpApp(WidgetTester tester, ProviderContainer container, {Duration checking = Duration.zero,
    String? Function(String path)? gate}) async {
  final router = GoRouter(
    // 和真的 App 一样，每次跳转前都要先查登录和协议，第一页要过一会儿才定下来
    redirect: (_, state) => Future.delayed(checking, () => gate?.call(state.uri.path)),
    routes: [
      GoRoute(path: '/', builder: (_, __) => const Text('首页')),
      GoRoute(path: '/task/:id', builder: (_, state) => Text('详情 ${state.pathParameters['id']}')),
      GoRoute(path: '/ask/:id', builder: (_, state) => Text('提问 ${state.pathParameters['id']}')),
      for (final path in ['/login', '/legal/reconfirm', '/legal/terms', '/billing']) GoRoute(path: path, builder: (_, __) => Text(path)),
      GoRoute(path: '/form', builder: (_, __) => Material(child: TextField(key: const Key('form'), controller: formText))),
    ],
  );
  await tester.pumpWidget(UncontrolledProviderScope(
    container: container,
    child: testMaterialAppRouter(
      routerConfig: router,
      builder: (context, child) => PendingTaskOpener(router: router, child: child ?? const SizedBox.shrink()),
    ),
  ));
  await tester.pumpAndSettle();
  return router;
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

  testWidgets('冷启动：等第一页定下来再打开，返回能回到第一页', (tester) async {
    for (final (payload, page) in [('cold', '详情 cold'), ('plugin:u-1', '提问 u-1')]) {
      final container = ProviderContainer();
      addTearDown(container.dispose);
      container.read(pendingTaskOpenProvider.notifier).state = payload;

      final router = await pumpApp(tester, container, checking: const Duration(milliseconds: 50));
      await tester.pumpAndSettle(const Duration(milliseconds: 100));
      expect(find.text(page), findsOneWidget);

      router.pop();
      await tester.pumpAndSettle();
      expect(find.text('首页'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('正在启动、第一页还没定下来的时候点的：也等一下再打开', (tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);
    late GoRouter router;
    final starting = pumpApp(tester, container, checking: const Duration(milliseconds: 50)).then((r) => router = r);
    container.read(pendingTaskOpenProvider.notifier).state = 'plugin:u-1';
    await starting;
    await tester.pumpAndSettle(const Duration(milliseconds: 100));
    expect(find.text('提问 u-1'), findsOneWidget);

    router.pop();
    await tester.pumpAndSettle();
    expect(find.text('首页'), findsOneWidget);
  });

  testWidgets('停在登录页、重新同意协议的页面时先等着，过了再打开；任务和插件的都是', (tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);
    final router = await pumpApp(tester, container);
    for (final (gate, payload, page) in [('/login', 'abc', '详情 abc'), ('/legal/reconfirm', 'plugin:u-1', '提问 u-1')]) {
      router.go(gate);
      await tester.pumpAndSettle();
      container.read(pendingTaskOpenProvider.notifier).state = payload;
      await tester.pumpAndSettle();
      expect(find.text(gate), findsOneWidget);

      router.go('/');
      await tester.pumpAndSettle();
      expect(find.text(page), findsOneWidget);
    }
  });

  testWidgets('点开插件提醒：打开提问页；已经在提问页上就换掉，不叠起来', (tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);
    final router = await pumpApp(tester, container);
    Future<void> tap(String payload) async {
      container.read(pendingTaskOpenProvider.notifier).state = payload;
      await tester.pumpAndSettle();
    }

    await tap('plugin:u-1');
    expect(find.text('提问 u-1'), findsOneWidget);
    await tap('plugin:u-2');
    expect(find.text('提问 u-2'), findsOneWidget);

    router.pop();
    await tester.pumpAndSettle();
    expect(find.text('首页'), findsOneWidget);
  });

  testWidgets('登录页上点开服务条款：整个栈里有登录页就等着，不丢；回到登录页、再打开', (tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);
    final router = await pumpApp(tester, container);
    router.go('/login');
    await tester.pumpAndSettle();
    router.push('/legal/terms'); // 登录页上点"服务条款"
    await tester.pumpAndSettle();

    container.read(pendingTaskOpenProvider.notifier).state = 'abc';
    await tester.pumpAndSettle();
    expect(find.text('/legal/terms'), findsOneWidget);
    expect(container.read(pendingTaskOpenProvider), 'abc');

    router.pop();
    await tester.pumpAndSettle();
    expect(find.text('/login'), findsOneWidget);
    expect(container.read(pendingTaskOpenProvider), 'abc');

    router.go('/');
    await tester.pumpAndSettle();
    expect(find.text('详情 abc'), findsOneWidget);
    router.pop();
    await tester.pumpAndSettle();
    expect(find.text('首页'), findsOneWidget);
  });

  testWidgets('提问页上面又开了一页（填了一半）：点另一条提醒，打开新的提问页；返回一次回到那一页，填的字还在', (tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);
    final router = await pumpApp(tester, container);
    container.read(pendingTaskOpenProvider.notifier).state = 'plugin:u-1';
    await tester.pumpAndSettle();
    expect(find.text('提问 u-1'), findsOneWidget);

    router.push('/form');
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('form')), '填了一半');
    container.read(pendingTaskOpenProvider.notifier).state = 'plugin:u-2';
    await tester.pumpAndSettle();
    expect(find.text('提问 u-2'), findsOneWidget);

    router.pop();
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('form')), findsOneWidget);
    expect(formText.text, '填了一半');
  });

  testWidgets('点了才被拦到重新同意协议的页面：同意以后接着打开；任务和插件的都是', (tester) async {
    for (final (payload, page) in [('abc', '详情 abc'), ('plugin:u-1', '提问 u-1')]) {
      final container = ProviderContainer();
      addTearDown(container.dispose);
      var agreed = false;
      final router = await pumpApp(tester, container,
          gate: (path) => agreed || path == '/' || path.startsWith('/legal') ? null : '/legal/reconfirm');
      container.read(pendingTaskOpenProvider.notifier).state = payload;
      await tester.pumpAndSettle();
      expect(find.text('/legal/reconfirm'), findsOneWidget);

      agreed = true;
      router.go('/');
      await tester.pumpAndSettle();
      expect(find.text(page), findsOneWidget);

      router.pop();
      await tester.pumpAndSettle();
      expect(find.text('首页'), findsOneWidget);
      expect(container.read(pendingTaskOpenProvider), isNull);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('看完已经离开的，之后退出登录再登录：不会又打开', (tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);
    final router = await pumpApp(tester, container);
    container.read(pendingTaskOpenProvider.notifier).state = 'abc';
    await tester.pumpAndSettle();
    router.pop();
    await tester.pumpAndSettle();
    router.go('/login');
    await tester.pumpAndSettle();
    expect(container.read(pendingTaskOpenProvider), isNull);
    router.go('/');
    await tester.pumpAndSettle();
    expect(find.text('首页'), findsOneWidget);
  });
}
