import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/chat/widgets/voice_message.dart';

// 和聊天页同样的结构：外层 Scaffold 有底部导航栏，输入区在内容的最下面，麦克风在输入区里
Widget _page({required GlobalKey inputKey, required Key micKey, required VoidCallback onMic, double inputHeight = 64}) => MaterialApp(
      home: Scaffold(
        body: Column(
          children: [
            const Expanded(child: SizedBox.expand()),
            Container(
              key: inputKey,
              height: inputHeight,
              alignment: Alignment.centerLeft,
              child: GestureDetector(
                key: micKey,
                behavior: HitTestBehavior.opaque,
                onTap: onMic,
                child: const SizedBox(width: 44, height: 44, child: Icon(Icons.mic_none)),
              ),
            ),
          ],
        ),
        bottomNavigationBar: const SizedBox(height: 56),
      ),
    );

void main() {
  testWidgets('提示出现后麦克风按钮仍然点得到，提示不盖住输入区', (tester) async {
    final inputKey = GlobalKey();
    const micKey = Key('mic');
    var taps = 0;
    await tester.pumpWidget(_page(inputKey: inputKey, micKey: micKey, onMic: () => taps++));

    showVoiceMessage(tester.element(find.byKey(micKey)), inputKey, '没听清，请再说一次');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
    expect(find.text('没听清，请再说一次'), findsOneWidget);

    await tester.tap(find.byKey(micKey));
    expect(taps, 1);

    // SnackBar 控件的外框包含外边距，量里面的文字才是看得见的提示条
    final textBottom = tester.getBottomLeft(find.text('没听清，请再说一次')).dy;
    final inputTop = tester.getTopLeft(find.byKey(inputKey)).dy;
    expect(textBottom, lessThanOrEqualTo(inputTop));
  });

  testWidgets('输入区变高（多行输入）时，提示跟着抬高', (tester) async {
    final inputKey = GlobalKey();
    const micKey = Key('mic');
    var taps = 0;
    await tester.pumpWidget(_page(inputKey: inputKey, micKey: micKey, onMic: () => taps++, inputHeight: 140));

    showVoiceMessage(tester.element(find.byKey(micKey)), inputKey, '提示');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));

    await tester.tap(find.byKey(micKey));
    expect(taps, 1);
    expect(tester.getBottomLeft(find.text('提示')).dy, lessThanOrEqualTo(tester.getTopLeft(find.byKey(inputKey)).dy));
  });

  testWidgets('新的提示替换旧的，不会叠在一起', (tester) async {
    final inputKey = GlobalKey();
    const micKey = Key('mic');
    await tester.pumpWidget(_page(inputKey: inputKey, micKey: micKey, onMic: () {}));
    final context = tester.element(find.byKey(micKey));

    showVoiceMessage(context, inputKey, '第一条');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
    showVoiceMessage(context, inputKey, '第二条');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 600));

    expect(find.text('第一条'), findsNothing);
    expect(find.text('第二条'), findsOneWidget);
  });

  testWidgets('提示 3 秒后自己消失', (tester) async {
    final inputKey = GlobalKey();
    const micKey = Key('mic');
    await tester.pumpWidget(_page(inputKey: inputKey, micKey: micKey, onMic: () {}));
    showVoiceMessage(tester.element(find.byKey(micKey)), inputKey, '提示');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
    expect(find.text('提示'), findsOneWidget);

    await tester.pump(const Duration(seconds: 3));
    await tester.pump(const Duration(milliseconds: 500));
    expect(find.text('提示'), findsNothing);
  });
}
