import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:mysecretary/services/link_opener.dart';
import 'package:mysecretary/widgets/notes_text.dart';
import 'support/l10n_host.dart';

void main() {
  Widget buildApp(String notes, {LinkOpener? opener}) {
    final effectiveOpener = opener ?? LinkOpener();
    return ProviderScope(
      overrides: [linkOpenerProvider.overrideWithValue(effectiveOpener)],
      child: testMaterialApp(
        home: Scaffold(body: Padding(
          padding: const EdgeInsets.all(16),
          child: NotesText(notes),
        )),
      ),
    );
  }

  group('NotesText', () {
    testWidgets('https:// 链接有 TapGestureRecognizer，调用 openLinkOrToast', (tester) async {
      bool launched = false;
      final fakeOpener = LinkOpener(
        launch: (uri, {mode = LaunchMode.platformDefault}) async {
          launched = true;
          return true;
        },
      );
      const url = 'https://www.ted.com/talks/example';
      const notes = '先做腹式呼吸。$url\n来源：表达力 12 周';

      await tester.pumpWidget(buildApp(notes, opener: fakeOpener));
      await tester.pumpAndSettle();

      // 找包含 https:// 链接的 RichText
      final richTextFinder = find.byWidgetPredicate((w) {
        if (w is! RichText) return false;
        final root = w.text as TextSpan;
        return (root.children ?? []).any(
          (s) => s is TextSpan && (s.text?.startsWith('https://') == true),
        );
      });
      expect(richTextFinder, findsOneWidget, reason: '应找到含 https 链接的 RichText');

      final richText = tester.widget<RichText>(richTextFinder);
      final root = richText.text as TextSpan;
      final httpsSpan = (root.children ?? [])
          .whereType<TextSpan>()
          .firstWhere((s) => s.text?.startsWith('https://') == true);

      expect(httpsSpan.recognizer, isNotNull, reason: 'https 链接应有 recognizer');
      expect(httpsSpan.style?.color, isNotNull, reason: 'https 链接应有颜色');
      expect(httpsSpan.style?.decoration, TextDecoration.underline,
          reason: 'https 链接应有下划线');

      (httpsSpan.recognizer as TapGestureRecognizer).onTap!();
      await tester.pump();

      expect(launched, isTrue, reason: 'tap 后应调用 LinkOpener.open');
    });

    testWidgets('http:// 地址按普通文字显示，无 TapGestureRecognizer', (tester) async {
      bool launched = false;
      final fakeOpener = LinkOpener(
        launch: (uri, {mode = LaunchMode.platformDefault}) async {
          launched = true;
          return true;
        },
      );
      const notes = 'http://example.com 普通文字';

      await tester.pumpWidget(buildApp(notes, opener: fakeOpener));
      await tester.pumpAndSettle();

      // 找到 RichText（http 不被正则匹配，整体为单个普通 TextSpan）
      final richTextFinder = find.byWidgetPredicate((w) {
        if (w is! RichText) return false;
        return w.text.toPlainText().contains('http://example.com');
      });
      expect(richTextFinder, findsOneWidget);

      final richText = tester.widget<RichText>(richTextFinder);

      void assertNoRecognizer(InlineSpan span) {
        if (span is TextSpan) {
          expect(span.recognizer, isNull,
              reason: 'http:// 文字不应有 recognizer，text=${span.text}');
          for (final child in span.children ?? []) {
            assertNoRecognizer(child);
          }
        }
      }

      assertNoRecognizer(richText.text);
      expect(launched, isFalse);
    });

    testWidgets('不含 URL 的纯文字正常渲染', (tester) async {
      const notes = '先做 3 分钟腹式呼吸，然后对着镜子练习。';
      await tester.pumpWidget(buildApp(notes));
      await tester.pumpAndSettle();

      final richTextFinder = find.byWidgetPredicate(
        (w) => w is RichText && w.text.toPlainText().contains('腹式呼吸'),
      );
      expect(richTextFinder, findsOneWidget);

      final richText = tester.widget<RichText>(richTextFinder);
      final root = richText.text as TextSpan;
      // 纯文字：要么 children 为空，要么只有无 recognizer 的 span
      if (root.children != null) {
        for (final c in root.children!) {
          if (c is TextSpan) {
            expect(c.recognizer, isNull);
          }
        }
      } else {
        expect(root.recognizer, isNull);
      }
    });

    testWidgets('链接后紧跟中文标点，链接文字不含标点', (tester) async {
      const notes = '看这里https://example.com/a。然后';

      await tester.pumpWidget(buildApp(notes));
      await tester.pumpAndSettle();

      final richTextFinder = find.byWidgetPredicate((w) {
        if (w is! RichText) return false;
        final root = w.text as TextSpan;
        return (root.children ?? []).any(
          (s) => s is TextSpan && (s.text?.startsWith('https://') == true),
        );
      });
      expect(richTextFinder, findsOneWidget, reason: '应找到含 https 链接的 RichText');

      final richText = tester.widget<RichText>(richTextFinder);
      final root = richText.text as TextSpan;
      final httpsSpan = (root.children ?? [])
          .whereType<TextSpan>()
          .firstWhere((s) => s.text?.startsWith('https://') == true);

      expect(httpsSpan.text, 'https://example.com/a',
          reason: '链接文字应在中文句号前截止');

      // 句号及其后的文字应在下一个普通 span 里
      final afterSpan = (root.children ?? [])
          .whereType<TextSpan>()
          .firstWhere((s) => s.recognizer == null && (s.text?.startsWith('。') == true));
      expect(afterSpan.text, startsWith('。'), reason: '句号后的文字应在无 recognizer 的 span 里');
    });

    testWidgets('跟随系统字号：textScaler 传递到 RichText', (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          overrides: [linkOpenerProvider.overrideWithValue(LinkOpener())],
          child: testMaterialApp(
            home: const Scaffold(
              body: MediaQuery(
                data: MediaQueryData(
                  textScaler: TextScaler.linear(2.0),
                ),
                child: NotesText('参考 https://example.com/a 了解详情'),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final richTextFinder = find.byWidgetPredicate(
        (w) => w is RichText && w.text.toPlainText().contains('参考'),
      );
      expect(richTextFinder, findsOneWidget);

      final richText = tester.widget<RichText>(richTextFinder);
      expect(richText.textScaler, const TextScaler.linear(2.0),
          reason: 'RichText 应使用 MediaQuery.textScalerOf(context) 以支持无障碍字号');
    });
  });
}
