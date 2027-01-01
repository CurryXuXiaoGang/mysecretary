import 'dart:io';
import 'package:flutter_test/flutter_test.dart';

// 原生代码在 flutter test 里跑不到，这里只守住几条写法；行为用 tool/calendar_check 在模拟器上验
void main() {
  final kotlin = File('android/app/src/main/kotlin/com/curryxu/mysecretary/MainActivity.kt').readAsStringSync();
  final swift = File('ios/Runner/AppDelegate.swift').readAsStringSync();

  test('读写系统日历不在界面线程：单线程排队，结果回界面线程', () {
    expect(kotlin, contains('Executors.newSingleThreadExecutor()'));
    expect(kotlin, contains('runOnUiThread'));
    expect(RegExp(r'doSyncEvents\(').allMatches(kotlin), hasLength(2), reason: '定义一处、后台队列里调用一处');
    expect(swift, contains('calendarQueue = DispatchQueue(label:'));
    expect(swift, matches(RegExp(r'calendarQueue\.async \{\s+let count = self\.doSyncEvents')));
  });

  test('安卓分批提交，不逐条写', () {
    expect(kotlin, contains('applyBatch'));
    expect(kotlin, isNot(contains('contentResolver.insert')));
  });

  test('写之前先和系统日历里现有的比对', () {
    expect(kotlin, contains('if (existing == wanted) return wanted.size'));
    expect(swift, contains('if existing == next { return wanted.count }'));
  });
}
