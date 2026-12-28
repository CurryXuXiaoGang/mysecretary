import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/main.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/services/page_tracker.dart';
import 'support/l10n_host.dart';

class _LoggedOutAuth extends AuthNotifier {}

GoRouter _router() => GoRouter(
      initialLocation: '/chat',
      routes: [
        ShellRoute(
          builder: (_, __, child) => child,
          routes: [
            for (final path in ['/chat', '/calendar']) GoRoute(path: path, builder: (_, __) => const SizedBox()),
          ],
        ),
        GoRoute(path: '/task/:id', builder: (_, __) => const SizedBox()),
        GoRoute(path: '/plugins/:id/edit', builder: (_, __) => const SizedBox()),
      ],
    );

void main() {
  Future<GoRouter> pump(WidgetTester tester) async {
    final router = _router();
    PageTracker.attach(router);
    await tester.pumpWidget(MaterialApp.router(routerConfig: router));
    await tester.pumpAndSettle();
    return router;
  }

  testWidgets('ShellRoute 内外都给路由模板', (tester) async {
    final router = await pump(tester);
    expect(PageTracker.current, '/chat');
    router.go('/calendar');
    await tester.pumpAndSettle();
    expect(PageTracker.current, '/calendar');
    router.go('/task/abc123');
    await tester.pumpAndSettle();
    expect(PageTracker.current, '/task/:id');
    router.go('/plugins/p1/edit');
    await tester.pumpAndSettle();
    expect(PageTracker.current, '/plugins/:id/edit');
  });

  testWidgets('push 打开的详情页也认得出，返回后回到原页', (tester) async {
    final router = await pump(tester);
    router.go('/calendar');
    await tester.pumpAndSettle();
    router.push('/task/abc123'); // ignore: unawaited_futures
    await tester.pumpAndSettle();
    expect(PageTracker.current, '/task/:id');
    router.pop();
    await tester.pumpAndSettle();
    expect(PageTracker.current, '/calendar');
  });

  testWidgets('不存在的路径记成 /', (tester) async {
    final router = await pump(tester);
    router.go('/nowhere/abc');
    await tester.pumpAndSettle();
    expect(PageTracker.current, '/');
  });

  testWidgets('换了路由实例后只跟新的', (tester) async {
    final old = await pump(tester);
    final next = _router();
    PageTracker.attach(next);
    PageTracker.attach(next);
    await tester.pumpWidget(MaterialApp.router(key: UniqueKey(), routerConfig: next));
    await tester.pumpAndSettle();
    next.go('/calendar');
    await tester.pumpAndSettle();
    old.go('/task/1');
    await tester.pumpAndSettle();
    expect(PageTracker.current, '/calendar');
  });

  testWidgets('真的 App 里接上了路由', (tester) async {
    tester.view.physicalSize = const Size(800, 1800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    PageTracker.attach(_router());
    await tester.pumpWidget(ProviderScope(
      overrides: [authProvider.overrideWith((ref) => _LoggedOutAuth()), testLanguageOverride],
      child: const MySecretaryApp(),
    ));
    await tester.pumpAndSettle();
    expect(PageTracker.current, '/login');
  });
}
