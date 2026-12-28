import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/task_reminder/reminder_rules.dart';
import 'support/task_fixtures.dart';

void main() {
  final now = DateTime(2026, 12, 16, 14, 0);

  test('有开始和结束时间、未完成、开始时刻在将来的日级任务要通知', () {
    expect(remindableTasks([makeTask()], now), hasLength(1));
  });

  test('没有开始时间或结束时间的任务不通知', () {
    expect(remindableTasks([makeTask(startTime: null)], now), isEmpty);
    expect(remindableTasks([makeTask(endTime: null)], now), isEmpty);
  });

  test('已完成和已取消的任务不通知，同一天的其他任务照常', () {
    final tasks = [
      makeTask(id: 'done', status: 2),
      makeTask(id: 'gone', status: 3),
      makeTask(id: 'todo', startTime: '17:00'),
    ];
    expect(remindableTasks(tasks, now).map((t) => t.id), ['todo']);
  });

  test('不是日级的任务不通知', () {
    expect(remindableTasks([makeTask(level: 3)], now), isEmpty);
  });

  test('开始时刻已过或恰好等于现在的任务不通知', () {
    expect(remindableTasks([makeTask(startTime: '09:00')], now), isEmpty);
    expect(remindableTasks([makeTask(startTime: '14:00')], now), isEmpty);
  });

  test('恰好 7 × 24 小时包含，多 1 分钟不含', () {
    final edge = makeTask(id: 'edge', periodStart: '2026-12-23', startTime: '14:00');
    final over = makeTask(id: 'over', periodStart: '2026-12-23', startTime: '14:01');
    expect(remindableTasks([edge, over], now).map((t) => t.id), ['edge']);
  });

  test('通知编号稳定、为正、落在 31 位以内，不同任务通常不同', () {
    final a = reminderIdOf('0b9a7f4e-1111-4c1d-8a55-3f7d2c9a0001');
    expect(reminderIdOf('0b9a7f4e-1111-4c1d-8a55-3f7d2c9a0001'), a);
    expect(a, greaterThan(0));
    expect(a, lessThanOrEqualTo(0x7FFFFFFF));
    expect(reminderIdOf('0b9a7f4e-1111-4c1d-8a55-3f7d2c9a0002'), isNot(a));
  });

  test('通知带的内容分得清是任务还是插件；加上插件提醒之前排好的都算任务的', () {
    expect(pluginPayload('u-3f2a'), 'plugin:u-3f2a');
    expect(pluginIdOf('plugin:u-3f2a'), 'u-3f2a');
    expect(pluginIdOf('0b9a7f4e-1111-4c1d-8a55-3f7d2c9a0001'), isNull);
    expect(pluginIdOf(''), isNull);
  });
}
