// 在模拟器上验原生的日历同步（flutter test 跑不到原生代码）。用法见 README.md。
// 会往系统日历里写测试日程，只在模拟器上跑。
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

const channel = MethodChannel('com.example.mysecretary/calendar');
final today = DateTime(DateTime.now().year, DateTime.now().month, DateTime.now().day);

List<Map<String, dynamic>> events(int n, {String? changed}) => [
      for (var i = 0; i < n; i++)
        () {
          final start = today.add(Duration(days: 1 + i ~/ 5, hours: 9 + (i % 5) * 2));
          return {
            'title': i == 3 && changed != null ? changed : '测试日程 $i', 'startMs': start.millisecondsSinceEpoch,
            'endMs': start.add(const Duration(hours: 1)).millisecondsSinceEpoch, 'description': '备注 $i', 'taskId': '${1000 + i}',
          };
        }(),
    ];

Future<int?> sync(List<Map<String, dynamic>> list) => channel.invokeMethod<int>('syncEvents', {
      'ask': false, 'events': list, 'rangeStart': today.millisecondsSinceEpoch,
      'rangeEnd': today.add(const Duration(days: 31)).millisecondsSinceEpoch,
    });

void note(String line) {
  // ignore: avoid_print
  print('CHECK $line');
  File('${Directory.systemTemp.path}/check.log').writeAsStringSync('$line\n', mode: FileMode.append);
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const MaterialApp(home: Scaffold()));
  await Future.delayed(const Duration(seconds: 3));
  // 外面的脚本看到 STEP 就去查系统日历（或动手改），等几秒再继续
  Future<void> step(String name, Future<Object?> Function() run) async {
    final watch = Stopwatch()..start();
    final result = await run();
    note('STEP $name result=$result ${watch.elapsedMilliseconds}ms');
    await Future.delayed(const Duration(seconds: 12));
  }

  await step('first', () => sync(events(150)));
  await step('same', () => sync(events(150)));
  await step('changed', () => sync(events(150, changed: '改过的')));
  await step('fewer', () => sync(events(149)));
  // 挨得很近：不等前一次做完
  await step('overlap', () async => Future.wait([sync(events(150)), sync(events(100)), sync(events(150, changed: '最后一次'))]));
  await step('outside-delete', () async => 'waiting'); // 脚本在这一步从外面删掉几条
  await step('restore', () => sync(events(150, changed: '最后一次')));
  await step('empty', () => sync([]));
  note('DONE');
}
