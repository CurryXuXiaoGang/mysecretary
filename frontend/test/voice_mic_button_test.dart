import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/chat/widgets/voice_mic_button.dart';
import 'package:mysecretary/theme/app_theme.dart';

class _Probe {
  int starts = 0;
  int ends = 0;
  int cancels = 0;
  final armedChanges = <bool>[];
}

Widget _host(_Probe probe, {bool disabled = false, bool recording = false, bool armed = false}) => MaterialApp(
      theme: AppTheme.light,
      home: Scaffold(
        body: Center(
          child: VoiceMicButton(
            recording: recording,
            cancelArmed: armed,
            disabled: disabled,
            onStart: () => probe.starts++,
            onEnd: () => probe.ends++,
            onCancel: () => probe.cancels++,
            onCancelArmedChanged: probe.armedChanges.add,
          ),
        ),
      ),
    );

void main() {
  testWidgets('按下触发 onStart，抬起触发 onEnd', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(_host(probe));
    final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
    expect(probe.starts, 1);
    expect(probe.ends, 0);
    await gesture.up();
    expect(probe.ends, 1);
    expect(probe.cancels, 0);
  });

  testWidgets('上滑超过 80 像素进入取消态，滑回阈值以内退出取消态', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(_host(probe));
    final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
    await gesture.moveBy(const Offset(0, -90));
    expect(probe.armedChanges, [true]);
    await gesture.moveBy(const Offset(0, 30));
    expect(probe.armedChanges, [true, false]);
    await gesture.up();
  });

  testWidgets('上滑不到 80 像素不算取消态', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(_host(probe));
    final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
    await gesture.moveBy(const Offset(0, -60));
    expect(probe.armedChanges, isEmpty);
    await gesture.up();
  });

  testWidgets('手指横向滑出按钮不触发取消态，也不触发结束', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(_host(probe));
    final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
    await gesture.moveBy(const Offset(200, 0));
    expect(probe.armedChanges, isEmpty);
    expect(probe.ends, 0);
    expect(probe.cancels, 0);
    await gesture.up();
    expect(probe.ends, 1);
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
    expect(probe.armedChanges, isEmpty);
  });

  testWidgets('录音中显示实心麦克风图标，空闲时显示空心', (tester) async {
    await tester.pumpWidget(_host(_Probe()));
    expect(find.byIcon(Icons.mic_none), findsOneWidget);
    await tester.pumpWidget(_host(_Probe(), recording: true));
    expect(find.byIcon(Icons.mic), findsOneWidget);
  });
}
