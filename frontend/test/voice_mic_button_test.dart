import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/chat/widgets/voice_mic_button.dart';
import 'package:mysecretary/services/voice/voice_input_controller.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/l10n_host.dart';

class _Probe {
  int starts = 0;
  int ends = 0;
  int cancels = 0;
  final releases = <VoiceRelease>[];
}

VoiceMicButton _button(_Probe probe,
        {bool disabled = false, bool recording = false, VoiceRelease release = VoiceRelease.fill, bool busy = false}) =>
    VoiceMicButton(
      recording: recording,
      release: release,
      busy: busy,
      disabled: disabled,
      onStart: () => probe.starts++,
      onEnd: () => probe.ends++,
      onCancel: () => probe.cancels++,
      onReleaseChanged: probe.releases.add,
    );

Widget _host(_Probe probe,
        {bool disabled = false,
        bool recording = false,
        VoiceRelease release = VoiceRelease.fill,
        bool busy = false,
        Locale locale = testZh}) =>
    testMaterialApp(
      theme: AppTheme.light,
      locale: locale,
      home: Scaffold(
        body: Center(
          child: _button(probe, disabled: disabled, recording: recording, release: release, busy: busy),
        ),
      ),
    );

// 记下每一次震动
List<Object?> _mockHaptics(WidgetTester tester) {
  final vibrations = <Object?>[];
  tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
    if (call.method == 'HapticFeedback.vibrate') vibrations.add(call.arguments);
    return null;
  });
  addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null));
  return vibrations;
}

Future<TestGesture> _press(WidgetTester tester) => tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));

void main() {
  testWidgets('按下触发 onStart，抬起触发 onEnd', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(_host(probe));
    final gesture = await _press(tester);
    expect(probe.starts, 1);
    expect(probe.ends, 0);
    await gesture.up();
    expect(probe.ends, 1);
    expect(probe.cancels, 0);
  });

  testWidgets('上移 59 仍是原地，60 进入松开发送', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(_host(probe));
    final gesture = await _press(tester);
    await gesture.moveBy(const Offset(0, -59));
    expect(probe.releases, isEmpty);
    await gesture.moveBy(const Offset(0, -1));
    expect(probe.releases, [VoiceRelease.send]);
    await gesture.up();
  });

  testWidgets('下移 31 仍是原地，32 进入松开编辑', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(_host(probe));
    final gesture = await _press(tester);
    await gesture.moveBy(const Offset(0, 31));
    expect(probe.releases, isEmpty);
    await gesture.moveBy(const Offset(0, 1));
    expect(probe.releases, [VoiceRelease.edit]);
    await gesture.up();
  });

  testWidgets('进了松开发送：退回到 44 仍保持，43 回到原地；滑多远都保持', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(_host(probe));
    final gesture = await _press(tester);
    await gesture.moveBy(const Offset(0, -300));
    await gesture.moveBy(const Offset(0, 256)); // 离按下处 44
    expect(probe.releases, [VoiceRelease.send]);
    await gesture.moveBy(const Offset(0, 1)); // 43
    expect(probe.releases, [VoiceRelease.send, VoiceRelease.fill]);
    await gesture.up();
  });

  testWidgets('进了松开编辑：退回到 20 仍保持，19 回到原地', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(_host(probe));
    final gesture = await _press(tester);
    await gesture.moveBy(const Offset(0, 40));
    await gesture.moveBy(const Offset(0, -20)); // 20
    expect(probe.releases, [VoiceRelease.edit]);
    await gesture.moveBy(const Offset(0, -1)); // 19
    expect(probe.releases, [VoiceRelease.edit, VoiceRelease.fill]);
    await gesture.up();
  });

  testWidgets('斜着划按主方向算：水平位移更大时不进入，竖直更大时进入', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(_host(probe));
    final gesture = await _press(tester);
    await gesture.moveBy(const Offset(90, -70));
    await gesture.moveBy(const Offset(0, 110)); // 水平 90，下移 40
    expect(probe.releases, isEmpty);
    await gesture.moveBy(const Offset(-60, 0)); // 水平 30，下移 40
    expect(probe.releases, [VoiceRelease.edit]);
    await gesture.up();
  });

  testWidgets('只水平移动：状态不变，也不结束录音', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(_host(probe));
    final gesture = await _press(tester);
    await gesture.moveBy(const Offset(200, 0));
    await gesture.moveBy(const Offset(-400, 0));
    expect(probe.releases, isEmpty);
    expect(probe.ends, 0);
    expect(probe.cancels, 0);
    await gesture.up();
    expect(probe.ends, 1);
  });

  testWidgets('抬起时不按抬起那一点重新算', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(_host(probe));
    final center = tester.getCenter(find.byType(VoiceMicButton));
    final pointer = TestPointer(7);
    await tester.sendEventToBinding(pointer.down(center));
    await tester.sendEventToBinding(PointerUpEvent(pointer: 7, position: center - const Offset(0, 90)));
    expect(probe.releases, isEmpty);
    expect(probe.ends, 1);
  });

  testWidgets('每进一次发送或编辑震一次，保持和回到原地不震', (tester) async {
    final vibrations = _mockHaptics(tester);
    final probe = _Probe();
    await tester.pumpWidget(_host(probe));
    final gesture = await _press(tester);
    expect(vibrations, isEmpty);
    await gesture.moveBy(const Offset(0, -70));
    await gesture.moveBy(const Offset(0, -10));
    expect(vibrations, ['HapticFeedbackType.mediumImpact']);
    await gesture.moveBy(const Offset(0, 80));
    expect(vibrations, hasLength(1));
    await gesture.moveBy(const Offset(0, -70));
    expect(vibrations, hasLength(2));
    await gesture.moveBy(const Offset(0, 110)); // 直接从发送到编辑
    expect(vibrations, hasLength(3));
    await gesture.up();
  });

  testWidgets('这一次录音已经结束（到了时长上限）后手指还按着：滑动不再上报、不再震动', (tester) async {
    final vibrations = _mockHaptics(tester);
    final probe = _Probe();
    await tester.pumpWidget(_host(probe));
    final gesture = await _press(tester);
    await tester.pumpWidget(_host(probe, recording: true, busy: true));
    await tester.pumpWidget(_host(probe));
    await gesture.moveBy(const Offset(0, -90));
    expect(probe.releases, isEmpty);
    expect(vibrations, isEmpty);
    await gesture.up();
  });

  testWidgets('图标：空闲、原地、发送、编辑各不相同；录音时底色是主色', (tester) async {
    Color? background() => (tester
            .widget<Container>(find.descendant(of: find.byType(VoiceMicButton), matching: find.byType(Container)))
            .decoration as BoxDecoration)
        .color;
    await tester.pumpWidget(_host(_Probe()));
    expect(find.byIcon(Icons.mic_none), findsOneWidget);
    expect(background(), Colors.transparent);
    for (final (release, icon) in [
      (VoiceRelease.fill, Icons.mic),
      (VoiceRelease.send, Icons.send),
      (VoiceRelease.edit, Icons.keyboard),
    ]) {
      await tester.pumpWidget(_host(_Probe(), recording: true, busy: true, release: release));
      expect(find.byIcon(icon), findsOneWidget, reason: '$release');
      expect(background(), AppTheme.light.colorScheme.primary, reason: '$release');
    }
  });

  testWidgets('带抽屉的页面：从 x=13 按下向右上滑，抽屉不打开', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(testMaterialApp(
      theme: AppTheme.light,
      home: Scaffold(
        drawer: const Drawer(child: Text('抽屉')),
        body: Align(
          alignment: Alignment.bottomLeft,
          child: Padding(padding: const EdgeInsets.only(left: 12, bottom: 12), child: _button(probe)),
        ),
      ),
    ));
    final start = Offset(13, tester.getCenter(find.byType(VoiceMicButton)).dy);
    final gesture = await tester.startGesture(start);
    for (var i = 0; i < 10; i++) {
      await gesture.moveBy(const Offset(8, -9));
      await tester.pump(const Duration(milliseconds: 16));
    }
    expect(find.text('抽屉'), findsNothing);
    await gesture.up();
    await tester.pumpAndSettle();
    expect(find.text('抽屉'), findsNothing);
    expect(probe.releases, [VoiceRelease.send]);
    expect(probe.ends, 1);
  });

  for (final (locale, label, hint) in [
    (testZh, '语音输入', '再点两下结束'),
    (testEn, 'Voice input', 'Double tap to finish'),
  ]) {
    testWidgets('读屏（$locale）：激活一次开始，再激活一次结束', (tester) async {
      final semantics = tester.ensureSemantics();
      final probe = _Probe();
      await tester.pumpWidget(_host(probe, locale: locale));
      SemanticsNode node() => tester.getSemantics(find.bySemanticsLabel(label));
      expect(node(), matchesSemantics(label: label, isButton: true, hasTapAction: true, hasEnabledState: true, isEnabled: true));
      tester.semantics.tap(find.semantics.byLabel(label));
      expect((probe.starts, probe.ends), (1, 0));

      await tester.pumpWidget(_host(probe, locale: locale, recording: true, busy: true));
      expect(node(), matchesSemantics(label: label, hint: hint, isButton: true, hasTapAction: true, hasEnabledState: true, isEnabled: true));
      tester.semantics.tap(find.semantics.byLabel(label));
      expect((probe.starts, probe.ends), (1, 1));
      semantics.dispose();
    });
  }

  testWidgets('读屏：置灰和整理中激活无效', (tester) async {
    final semantics = tester.ensureSemantics();
    final probe = _Probe();
    for (final widget in [_host(probe, disabled: true), _host(probe, busy: true)]) {
      await tester.pumpWidget(widget);
      expect(tester.getSemantics(find.bySemanticsLabel('语音输入')), matchesSemantics(label: '语音输入', isButton: true, hasEnabledState: true));
    }
    expect((probe.starts, probe.ends), (0, 0));
    semantics.dispose();
  });

  testWidgets('系统取消了这次触摸（如弹出权限框）触发 onCancel，不触发 onEnd', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(_host(probe));
    final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
    await gesture.cancel();
    expect(probe.cancels, 1);
    expect(probe.ends, 0);
  });

  testWidgets('置灰时不响应任何触摸', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(_host(probe, disabled: true));
    final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
    await gesture.moveBy(const Offset(0, -90));
    await gesture.up();
    expect(probe.starts, 0);
    expect(probe.ends, 0);
    expect(probe.releases, isEmpty);
  });

  testWidgets('整理结果期间（busy）再次按下被忽略：不触发 onStart，其抬起和系统取消也不触发 onEnd、onCancel', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(_host(probe, busy: true));
    final center = tester.getCenter(find.byType(VoiceMicButton));
    final up = await tester.startGesture(center);
    await up.moveBy(const Offset(0, -90));
    await up.up();
    final cancelled = await tester.startGesture(center);
    await cancelled.cancel();
    expect(probe.starts, 0);
    expect(probe.ends, 0);
    expect(probe.cancels, 0);
    expect(probe.releases, isEmpty);
  });

  testWidgets('录音中第二根手指按下被忽略，它的抬起不会结束第一根手指的录音', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(_host(probe));
    final center = tester.getCenter(find.byType(VoiceMicButton));
    final first = await tester.startGesture(center, pointer: 1);
    final second = await tester.startGesture(center, pointer: 2);
    expect(probe.starts, 1);
    await second.up();
    expect(probe.ends, 0);
    await first.up();
    expect(probe.ends, 1);
  });

  testWidgets('忽略的那次按下结束后，下一次正常按下仍然可用', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(_host(probe, busy: true));
    final center = tester.getCenter(find.byType(VoiceMicButton));
    final ignored = await tester.startGesture(center);
    await ignored.up();
    await tester.pumpWidget(_host(probe));
    final gesture = await tester.startGesture(center);
    await gesture.up();
    expect(probe.starts, 1);
    expect(probe.ends, 1);
  });

  testWidgets('按住期间按钮被置灰再恢复：这次抬起照常结束录音，之后的按下仍然可用', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(_host(probe));
    final center = tester.getCenter(find.byType(VoiceMicButton));
    final gesture = await tester.startGesture(center);
    await tester.pumpWidget(_host(probe, disabled: true));
    await gesture.up();
    expect(probe.ends, 1);
    await tester.pumpWidget(_host(probe));
    final next = await tester.startGesture(center);
    await next.up();
    expect(probe.starts, 2);
    expect(probe.ends, 2);
  });
}
