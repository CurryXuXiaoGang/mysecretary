import 'package:flutter_test/flutter_test.dart';
import 'support/task_fixtures.dart';

void main() {
  test('copyWith 只改 status，其他字段原样保留', () {
    final task = makeTask(id: '7', title: '晨跑', periodStart: '2026-12-20', startTime: '07:00', endTime: '08:00', source: 3);

    final done = task.copyWith(status: 2);

    expect(done.status, 2);
    expect(done.isCompleted, isTrue);
    expect(done.id, '7');
    expect(done.userId, task.userId);
    expect(done.level, 4);
    expect(done.title, '晨跑');
    expect(done.periodStart, '2026-12-20');
    expect(done.periodEnd, '2026-12-20');
    expect(done.startTime, '07:00');
    expect(done.endTime, '08:00');
    expect(done.source, 3);
    expect(done.createdAt, task.createdAt);
    expect(done.updatedAt, task.updatedAt);
    expect(task.status, 1, reason: '原对象不变');
  });

  test('不传参数时得到状态相同的副本', () {
    final task = makeTask(status: 3);
    expect(task.copyWith().status, 3);
  });
}
