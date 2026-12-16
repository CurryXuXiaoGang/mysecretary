import 'package:flutter_test/flutter_test.dart';
import 'support/task_fixtures.dart';

void main() {
  test('startAt 由 periodStart 日期加 startTime 得出，按设备本地时间', () {
    expect(makeTask().startAt, DateTime(2026, 12, 16, 15, 0));
    expect(makeTask().endAt, DateTime(2026, 12, 16, 16, 0));
  });

  test('startTime 带秒时也能解析', () {
    expect(makeTask(startTime: '15:30:00').startAt, DateTime(2026, 12, 16, 15, 30));
  });

  test('00:00 开始的任务是当天零点', () {
    expect(makeTask(startTime: '00:00').startAt, DateTime(2026, 12, 16));
  });

  test('缺时间、时间或日期无法解析时为 null', () {
    expect(makeTask(startTime: null).startAt, isNull);
    expect(makeTask(endTime: null).endAt, isNull);
    expect(makeTask(startTime: 'abc').startAt, isNull);
    expect(makeTask(periodStart: '不是日期').startAt, isNull);
  });
}
