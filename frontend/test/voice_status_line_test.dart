import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/chat/widgets/voice_status_line.dart';
import 'package:mysecretary/services/voice/voice_input_controller.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/l10n_host.dart';

Widget host(VoiceInputState state, {Locale locale = testZh}) =>
    testMaterialApp(theme: AppTheme.light, locale: locale, home: Scaffold(body: VoiceStatusLine(state: state)));

void main() {
  testWidgets('空闲时什么都不显示', (tester) async {
    await tester.pumpWidget(host(const VoiceInputState()));
    expect(find.byType(Text), findsNothing);
  });

  const fill = VoiceInputState(phase: VoicePhase.recording, seconds: 12);
  const send = VoiceInputState(phase: VoicePhase.recording, release: VoiceRelease.send);
  const edit = VoiceInputState(phase: VoicePhase.recording, release: VoiceRelease.edit);

  for (final (locale, hintSend, recording, hintEdit) in [
    (testZh, '↑ 上滑直接发送', '松开放进输入框 · 12s', '↓ 下滑改字'),
    (testEn, '↑ Swipe up to send', 'Release to insert · 12s', '↓ Swipe down to edit'),
  ]) {
    testWidgets('录音中原地（$locale）：三行提示，caption 次要色', (tester) async {
      await tester.pumpWidget(host(fill, locale: locale));
      expect(tester.widgetList<Text>(find.byType(Text)).map((t) => t.data), [hintSend, recording, hintEdit]);
      for (final text in tester.widgetList<Text>(find.byType(Text))) {
        expect(text.style, AppText.caption.copyWith(color: AppColors.light.textSecondary));
        expect(text.textAlign, TextAlign.center);
      }
    });
  }

  for (final (state, locale, label, background, foreground) in [
    (send, testZh, '↑ 松开发送', AppColors.light.primary, AppColors.light.onPrimary),
    (send, testEn, '↑ Release to send', AppColors.light.primary, AppColors.light.onPrimary),
    (edit, testZh, '↓ 松开编辑', AppColors.light.primarySoft, AppColors.light.primary),
    (edit, testEn, '↓ Release to edit', AppColors.light.primarySoft, AppColors.light.primary),
  ]) {
    testWidgets('录音中 ${state.release.name}（$locale）：整宽块', (tester) async {
      await tester.pumpWidget(host(state, locale: locale));
      expect(find.byType(Text), findsOneWidget);
      expect(tester.widget<Text>(find.text(label)).style, AppText.bodyStrong.copyWith(color: foreground));
      final block = find.ancestor(of: find.text(label), matching: find.byType(DecoratedBox)).first;
      final decoration = tester.widget<DecoratedBox>(block).decoration as BoxDecoration;
      expect(decoration.color, background);
      expect(decoration.borderRadius, AppRadius.md);
      expect(tester.getSize(block).width, tester.getSize(find.byType(VoiceStatusLine)).width);
    });
  }

  for (final scale in [1.0, 2.0]) {
    testWidgets('三行和整宽块一样高，切换时输入条不跳（字号 $scale 倍）', (tester) async {
      final heights = <double>[];
      for (final state in [fill, send, edit]) {
        await tester.pumpWidget(testMaterialApp(
          theme: AppTheme.light,
          home: MediaQuery(
            data: MediaQueryData(textScaler: TextScaler.linear(scale)),
            child: Scaffold(body: Column(children: [VoiceStatusLine(state: state)])),
          ),
        ));
        heights.add(tester.getSize(find.byType(VoiceStatusLine)).height);
        expect(tester.takeException(), isNull);
      }
      expect(heights.toSet(), hasLength(1), reason: '$heights');
    });
  }

  for (final (release, locale, label) in [
    (VoiceRelease.send, testZh, '正在整理，完成后发送…'),
    (VoiceRelease.send, testEn, 'Processing, will send…'),
    (VoiceRelease.fill, testZh, '正在整理…'),
    (VoiceRelease.fill, testEn, 'Processing…'),
    (VoiceRelease.edit, testZh, '正在整理…'),
    (VoiceRelease.edit, testEn, 'Processing…'),
  ]) {
    testWidgets('整理结果时 ${release.name}（$locale）', (tester) async {
      await tester.pumpWidget(host(VoiceInputState(phase: VoicePhase.finishing, release: release), locale: locale));
      expect(tester.widget<Text>(find.text(label)).style,
          AppText.caption.copyWith(color: AppColors.light.textSecondary));
    });
  }

  for (final state in [send, edit]) {
    testWidgets('整宽块（${state.release.name}）：文字折行时左右也留白', (tester) async {
      tester.view.physicalSize = const Size(200, 600);
      tester.view.devicePixelRatio = 1.0;
      tester.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      await tester.pumpWidget(host(state, locale: testEn));
      final block = tester.getRect(find.byType(DecoratedBox).last);
      final label = tester.getRect(find.byType(Text));
      expect(label.left - block.left, greaterThanOrEqualTo(12));
      expect(block.right - label.right, greaterThanOrEqualTo(12));
    });
  }

  for (final state in [fill, send, edit]) {
    testWidgets('深色、2 倍字号（${state.release.name}）：用深色的颜色，不溢出', (tester) async {
      tester.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      await tester.pumpWidget(testMaterialApp(theme: AppTheme.dark, home: Scaffold(body: VoiceStatusLine(state: state))));
      final color = tester.widget<Text>(find.byType(Text).first).style!.color;
      expect(color, switch (state.release) {
        VoiceRelease.fill => AppColors.dark.textSecondary,
        VoiceRelease.send => AppColors.dark.onPrimary,
        VoiceRelease.edit => AppColors.dark.primary,
      });
      expect(tester.takeException(), isNull);
    });
  }
}
