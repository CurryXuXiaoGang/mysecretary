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

  testWidgets('录音中（中文界面）显示提示和已录秒数', (tester) async {
    await tester.pumpWidget(host(const VoiceInputState(phase: VoicePhase.recording, seconds: 12)));
    expect(find.text('松开完成，上滑取消 · 12s'), findsOneWidget);
  });

  testWidgets('录音中（英文界面）显示英文提示和已录秒数', (tester) async {
    await tester.pumpWidget(host(const VoiceInputState(phase: VoicePhase.recording, seconds: 7), locale: testEn));
    expect(find.text('Release to finish, swipe up to cancel · 7s'), findsOneWidget);
  });

  testWidgets('取消态（中文界面）显示「松开取消」', (tester) async {
    await tester.pumpWidget(host(const VoiceInputState(phase: VoicePhase.recording, cancelArmed: true)));
    expect(find.text('松开取消'), findsOneWidget);
  });

  testWidgets('取消态（英文界面）显示 Release to cancel', (tester) async {
    await tester.pumpWidget(
        host(const VoiceInputState(phase: VoicePhase.recording, cancelArmed: true), locale: testEn));
    expect(find.text('Release to cancel'), findsOneWidget);
  });

  testWidgets('整理结果时（中文界面）显示「正在整理…」', (tester) async {
    await tester.pumpWidget(host(const VoiceInputState(phase: VoicePhase.finishing)));
    expect(find.text('正在整理…'), findsOneWidget);
  });

  testWidgets('整理结果时（英文界面）显示 Processing…', (tester) async {
    await tester.pumpWidget(host(const VoiceInputState(phase: VoicePhase.finishing), locale: testEn));
    expect(find.text('Processing…'), findsOneWidget);
  });
}
