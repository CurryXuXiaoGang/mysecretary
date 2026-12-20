import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/main.dart';
import 'package:mysecretary/pages/legal/legal_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/l10n_host.dart';

class _LoggedOutAuth extends AuthNotifier {}

double _contrast(Color a, Color b) {
  final la = a.computeLuminance();
  final lb = b.computeLuminance();
  final hi = la > lb ? la : lb;
  final lo = la > lb ? lb : la;
  return (hi + 0.05) / (lo + 0.05);
}

List<Color> _fields(AppColors c) => [
      c.background, c.card, c.subtle, c.border, c.borderStrong,
      c.textPrimary, c.textSecondary, c.textWeak, c.disabled,
      c.primary, c.onPrimary, c.onPrimaryWeak, c.primarySoft,
      c.success, c.successSoft, c.warning, c.warningSoft, c.danger, c.dangerSoft,
      c.ink, c.onInk, c.onInkWeak,
    ];

void main() {
  group('follows the system appearance', () {
    Widget app() => ProviderScope(
          overrides: [authProvider.overrideWith((ref) => _LoggedOutAuth()), testLanguageOverride],
          child: const MySecretaryApp(),
        );

    void useSystem(WidgetTester tester, Brightness b) {
      tester.view.physicalSize = const Size(800, 1800);
      tester.view.devicePixelRatio = 1.0;
      tester.platformDispatcher.platformBrightnessTestValue = b;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
    }

    ThemeData themeOf(WidgetTester tester) => Theme.of(tester.element(find.byKey(const Key('login_email'))));

    testWidgets('light system uses the light theme', (tester) async {
      useSystem(tester, Brightness.light);
      await tester.pumpWidget(app());
      await tester.pumpAndSettle();

      final theme = themeOf(tester);
      expect(theme.brightness, Brightness.light);
      expect(theme.scaffoldBackgroundColor, AppColors.light.background);
      expect(theme.extension<AppColors>(), AppColors.light);
    });

    testWidgets('dark system uses the dark theme', (tester) async {
      useSystem(tester, Brightness.dark);
      await tester.pumpWidget(app());
      await tester.pumpAndSettle();

      final theme = themeOf(tester);
      expect(theme.brightness, Brightness.dark);
      expect(theme.scaffoldBackgroundColor, AppColors.dark.background);
      expect(theme.extension<AppColors>(), AppColors.dark);
    });

    testWidgets('switching the system appearance while running keeps the page and typed text', (tester) async {
      useSystem(tester, Brightness.light);
      await tester.pumpWidget(app());
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('login_email')), 'me@example.com');
      await tester.pump();
      expect(themeOf(tester).brightness, Brightness.light);

      tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
      await tester.pumpAndSettle();

      expect(themeOf(tester).brightness, Brightness.dark);
      expect(themeOf(tester).scaffoldBackgroundColor, AppColors.dark.background);
      expect(find.byKey(const Key('login_submit')), findsOneWidget);
      expect(find.text('me@example.com'), findsOneWidget);

      tester.platformDispatcher.platformBrightnessTestValue = Brightness.light;
      await tester.pumpAndSettle();
      expect(themeOf(tester).brightness, Brightness.light);
      expect(find.text('me@example.com'), findsOneWidget);
    });

    testWidgets('status bar icons flip with the appearance', (tester) async {
      expect(AppTheme.light.appBarTheme.systemOverlayStyle!.statusBarIconBrightness, Brightness.dark);
      expect(AppTheme.dark.appBarTheme.systemOverlayStyle!.statusBarIconBrightness, Brightness.light);
    });
  });

  group('dark palette readability (>= 4.5:1)', () {
    const c = AppColors.dark;
    final surfaces = {'background': c.background, 'card': c.card, 'subtle': c.subtle};

    test('text on every surface', () {
      for (final s in surfaces.entries) {
        for (final t in {'textPrimary': c.textPrimary, 'textSecondary': c.textSecondary, 'textWeak': c.textWeak}.entries) {
          expect(_contrast(t.value, s.value), greaterThanOrEqualTo(4.5), reason: '${t.key} on ${s.key}');
        }
      }
    });

    test('primary text and icons on every surface', () {
      for (final s in surfaces.entries) {
        expect(_contrast(c.primary, s.value), greaterThanOrEqualTo(4.5), reason: 'primary on ${s.key}');
      }
    });

    test('text on primary fills (buttons, user bubble) and on primary soft backgrounds', () {
      expect(_contrast(c.onPrimary, c.primary), greaterThanOrEqualTo(4.5));
      expect(_contrast(Color.alphaBlend(c.onPrimaryWeak, c.primary), c.primary), greaterThanOrEqualTo(4.5), reason: 'weak text on primary (user bubble time)');
      expect(_contrast(c.primary, Color.alphaBlend(c.primarySoft, c.card)), greaterThanOrEqualTo(4.5));
    });

    test('status colors on the card and on their own soft backgrounds', () {
      final pairs = {
        'success': (c.success, c.successSoft),
        'warning': (c.warning, c.warningSoft),
        'danger': (c.danger, c.dangerSoft),
      };
      for (final p in pairs.entries) {
        expect(_contrast(p.value.$1, c.card), greaterThanOrEqualTo(4.5), reason: '${p.key} on card');
        expect(_contrast(p.value.$1, Color.alphaBlend(p.value.$2, c.card)), greaterThanOrEqualTo(4.5), reason: '${p.key} on soft');
      }
    });

    test('text on the raised ink block (balance card, snack bar)', () {
      expect(_contrast(c.onInk, c.ink), greaterThanOrEqualTo(4.5));
      expect(_contrast(Color.alphaBlend(c.onInkWeak, c.ink), c.ink), greaterThanOrEqualTo(4.5));
    });
  });

  group('AppColors.lerp', () {
    test('returns each end at 0 and 1, and the per-color midpoint at 0.5', () {
      const a = AppColors.light;
      const b = AppColors.dark;
      expect(_fields(a.lerp(b, 0)), _fields(a));
      expect(_fields(a.lerp(b, 1)), _fields(b));

      final mid = _fields(a.lerp(b, 0.5));
      final fa = _fields(a);
      final fb = _fields(b);
      for (var i = 0; i < mid.length; i++) {
        expect(mid[i], Color.lerp(fa[i], fb[i], 0.5), reason: 'field #$i');
      }
    });

    test('ignores a foreign extension', () {
      expect(AppColors.light.lerp(null, 0.7), AppColors.light);
    });
  });

  group('themeLegalHtml', () {
    const html = '<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{color:#333}</style></head><body><h1>x</h1></body></html>';

    test('dark: inserts the override style right before </head> with the dark colors', () {
      final out = themeLegalHtml(html, AppColors.dark, Brightness.dark);

      expect(out.contains('</style><style>'), isTrue);
      expect(out.indexOf('<style>:root'), lessThan(out.indexOf('</head>')));
      expect(out.endsWith('</head><body><h1>x</h1></body></html>'), isTrue);
      expect(out.contains('background:#0f1011 !important'), isTrue);
      expect(out.contains('color:#f7f8f8 !important'), isTrue);
      expect(out.contains('a{color:#8296f7 !important}'), isTrue);
      expect(out.contains('td,th{border-color:#34343a !important}'), isTrue);
      expect(out.contains('h2{border-bottom-color:#23252a !important}'), isTrue);
      expect('</head>'.allMatches(out).length, 1);
    });

    test('dark: matches </head> case-insensitively', () {
      final out = themeLegalHtml('<HTML><HEAD></HEAD><BODY>x</BODY></HTML>', AppColors.dark, Brightness.dark);
      expect(out.indexOf('<style>'), lessThan(out.indexOf('</HEAD>')));
    });

    test('dark: without </head> the style goes first', () {
      final out = themeLegalHtml('<p>no head</p>', AppColors.dark, Brightness.dark);
      expect(out.startsWith('<style>'), isTrue);
      expect(out.endsWith('<p>no head</p>'), isTrue);
    });

    test('light: returns the server HTML untouched', () {
      expect(themeLegalHtml(html, AppColors.light, Brightness.light), same(html));
    });
  });
}
