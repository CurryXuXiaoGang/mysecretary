import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/crash/stack_parser.dart';

void main() {
  test('解析包和 SDK 帧，函数名里的空格换成下划线', () {
    final frames = parseDartStack('''
#0      ChatPage.build (package:mysecretary/pages/chat/chat_page.dart:12:5)
#1      _rootRun.<anonymous closure> (dart:async/zone.dart:1399:13)
<asynchronous suspension>
#2      new Foo._internal (package:dio/src/dio.dart:7)
''');
    expect(frames, [
      {'fn': 'ChatPage.build', 'file': 'package:mysecretary/pages/chat/chat_page.dart', 'line': 12, 'col': 5},
      {'fn': '_rootRun.<anonymous_closure>', 'file': 'dart:async/zone.dart', 'line': 1399, 'col': 13},
      {'fn': 'new_Foo._internal', 'file': 'package:dio/src/dio.dart', 'line': 7, 'col': 0},
    ]);
  });

  test('最多 30 帧', () {
    final stack = List.generate(50, (i) => '#$i      f$i (package:mysecretary/a.dart:${i + 1}:1)').join('\n');
    final frames = parseDartStack(stack);
    expect(frames.length, 30);
    expect(frames.last['line'], 30);
  });

  test('不是帧格式的行、本机路径、越界的行号和路径都不要', () {
    final frames = parseDartStack('''
Bad state: 我的秘密 secret
  #0      indented (package:mysecretary/a.dart:1:1)
#0      main (file:///Users/someone/x.dart:1:1)
#1      f (package:mysecretary/../a.dart:1:1)
#2      f (package:mysecretary/中文.dart:1:1)
#3      f (package:mysecretary/a.dart:99999999999999999999:1)
#4      f (package:mysecretary/a.dart:10000001:1)
#5      f (package:${'a' * 200}/a.dart:1:1)
#00 abs 000072 virt 000072 _kDartIsolateSnapshotInstructions+0x12
''');
    expect(frames, isEmpty);
  });

  test('函数名过字符集；带别的空格的不当函数名', () {
    final frames = parseDartStack('''
#0      my secret words (package:mysecretary/a.dart:1:1)
#1      _State&Foo.秘密x (package:mysecretary/a.dart:2:1)
#2      ${'a' * 200} (package:mysecretary/a.dart:3:1)
''');
    expect(frames[0], {'file': 'package:mysecretary/a.dart', 'line': 1, 'col': 1});
    expect(frames[1]['fn'], '_StateFoo.x');
    expect((frames[2]['fn'] as String).length, 120);
  });

  test('消息原文里长得像帧的行不解析', () {
    const message = 'Bad state: #0      leaked_words (package:leak/words.dart:1:1)\n#1      more_words (package:leak/more.dart:2:2)';
    final frames = parseDartStack(
      '$message\n#0      real (package:mysecretary/a.dart:3:4)',
      errorText: message,
    );
    expect(frames, [
      {'fn': 'real', 'file': 'package:mysecretary/a.dart', 'line': 3, 'col': 4},
    ]);
  });

  test('构建编号里十六进制字符不足 8 个时不带 id', () {
    expect(binaryFrame('so', 'libapp.so', 1, id: '--------').containsKey('id'), isFalse);
    expect(binaryFrame('so', 'libapp.so', 1, id: 'abcd-ef0').containsKey('id'), isFalse);
    expect(binaryFrame('so', 'libapp.so', 1, id: 'abcd-ef01')['id'], 'abcd-ef01');
  });
}
