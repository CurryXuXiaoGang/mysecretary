import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:mysecretary/services/link_opener.dart';
import 'support/l10n_host.dart';

void main() {
  // ---- LinkOpener.open ----
  group('LinkOpener.open', () {
    test('成功：调用 launch，使用 LaunchMode.externalApplication，返回 true', () async {
      LaunchMode? capturedMode;
      Uri? capturedUri;
      final opener = LinkOpener(
        launch: (uri, {mode = LaunchMode.platformDefault}) async {
          capturedUri = uri;
          capturedMode = mode;
          return true;
        },
      );

      final result = await opener.open('https://example.com/news');

      expect(result, isTrue);
      expect(capturedMode, LaunchMode.externalApplication);
      expect(capturedUri, Uri.parse('https://example.com/news'));
    });

    test('launch 返回 false：open 也返回 false', () async {
      final opener = LinkOpener(
        launch: (uri, {mode = LaunchMode.platformDefault}) async => false,
      );

      expect(await opener.open('https://example.com'), isFalse);
    });

    test('launch 抛出异常：open 返回 false，不向外抛', () async {
      final opener = LinkOpener(
        launch: (uri, {mode = LaunchMode.platformDefault}) async => throw Exception('unsupported'),
      );

      expect(await opener.open('https://example.com'), isFalse);
    });

    test('无效 URL（非 http/https）：返回 false，不调用 launch', () async {
      bool launched = false;
      final opener = LinkOpener(
        launch: (uri, {mode = LaunchMode.platformDefault}) async {
          launched = true;
          return true;
        },
      );

      expect(await opener.open('not-a-valid-url'), isFalse);
      expect(launched, isFalse);
    });

    test('空字符串 URL：返回 false，不调用 launch', () async {
      bool launched = false;
      final opener = LinkOpener(
        launch: (uri, {mode = LaunchMode.platformDefault}) async {
          launched = true;
          return true;
        },
      );

      expect(await opener.open(''), isFalse);
      expect(launched, isFalse);
    });
  });

  // ---- openLinkOrToast ----
  group('openLinkOrToast', () {
    Widget buildApp(LinkOpener opener, String url, {Locale locale = testZh}) => ProviderScope(
          overrides: [linkOpenerProvider.overrideWithValue(opener)],
          child: testMaterialApp(
            home: Scaffold(
              body: Consumer(
                builder: (context, ref, _) => ElevatedButton(
                  onPressed: () => openLinkOrToast(context, ref, url),
                  child: const Text('open'),
                ),
              ),
            ),
            locale: locale,
          ),
        );

    testWidgets('英文界面：打不开时提示 Couldn\'t open this link', (tester) async {
      final opener = LinkOpener(launch: (uri, {mode = LaunchMode.platformDefault}) async => false);
      await tester.pumpWidget(buildApp(opener, 'https://example.com', locale: testEn));
      await tester.tap(find.byType(ElevatedButton));
      await tester.pumpAndSettle();
      expect(find.text("Couldn't open this link"), findsOneWidget);
    });

    testWidgets('成功时不显示提示', (tester) async {
      final opener = LinkOpener(
        launch: (uri, {mode = LaunchMode.platformDefault}) async => true,
      );
      await tester.pumpWidget(buildApp(opener, 'https://example.com'));

      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();

      expect(find.text('打不开这个链接'), findsNothing);
    });

    testWidgets('launch 返回 false 时显示「打不开这个链接」SnackBar', (tester) async {
      final opener = LinkOpener(
        launch: (uri, {mode = LaunchMode.platformDefault}) async => false,
      );
      await tester.pumpWidget(buildApp(opener, 'https://example.com'));

      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();

      expect(find.text('打不开这个链接'), findsOneWidget);
    });

    testWidgets('launch 抛错时也显示「打不开这个链接」SnackBar', (tester) async {
      final opener = LinkOpener(
        launch: (uri, {mode = LaunchMode.platformDefault}) async => throw Exception('err'),
      );
      await tester.pumpWidget(buildApp(opener, 'https://example.com'));

      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();

      expect(find.text('打不开这个链接'), findsOneWidget);
    });
  });
}
