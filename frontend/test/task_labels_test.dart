import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_localizations.dart';
import 'package:mysecretary/models/task.dart';
import 'support/task_fixtures.dart';

void main() {
  final zh = lookupAppLocalizations(const Locale('zh'));
  final en = lookupAppLocalizations(const Locale('en'));

  test('层级名', () {
    final expected = {1: ('年', 'Year'), 5: ('季', 'Quarter'), 2: ('月', 'Month'), 3: ('周', 'Week'), 4: ('日', 'Day')};
    for (final e in expected.entries) {
      final task = makeTask(id: 't${e.key}', title: 'x', level: e.key);
      expect(task.levelLabel(zh), e.value.$1);
      expect(task.levelLabel(en), e.value.$2);
    }
  });

  test('已完成和已取消', () {
    expect(makeTask(id: '1', title: 'x', status: 2).statusKind, TaskStatusKind.completed);
    expect(makeTask(id: '1', title: 'x', status: 2).statusLabel(zh), '已完成');
    expect(makeTask(id: '1', title: 'x', status: 2).statusLabel(en), 'Done');
    expect(makeTask(id: '1', title: 'x', status: 3).statusKind, TaskStatusKind.cancelled);
    expect(makeTask(id: '1', title: 'x', status: 3).statusLabel(en), 'Cancelled');
  });

  test('没做到：有原因时接在后面，没有原因只写没做到', () {
    final bare = makeTask(id: '1', title: 'x', level: 2, status: 4);
    expect(bare.statusKind, TaskStatusKind.missed);
    expect(bare.statusLabel(zh), '没做到');
    expect(bare.statusLabel(en), 'Missed');

    final noted = makeTask(id: '1', title: 'x', level: 2, status: 4, outcomeNote: '加班太多');
    expect(noted.statusLabel(zh), '没做到 · 加班太多');
    expect(noted.statusLabel(en), 'Missed · 加班太多');
  });

  test('接口里的原因两种写法都认，copyWith 不丢原因', () {
    final json = taskToJson(makeTask(id: '1', title: 'x', level: 2, status: 4));
    expect(Task.fromJson({...json, 'outcomeNote': '加班太多'}).outcomeNote, '加班太多');
    expect(Task.fromJson({...json, 'outcome_note': '下雨'}).outcomeNote, '下雨');
    expect(Task.fromJson({...json}..remove('outcomeNote')).outcomeNote, isNull);
    expect(makeTask(id: '1', title: 'x', status: 4, outcomeNote: '下雨').copyWith(status: 4).outcomeNote, '下雨');
  });

  test('进行中、未开始、未确认的文案', () {
    final labels = {
      TaskStatusKind.inProgress: ('进行中', 'In progress'),
      TaskStatusKind.notStarted: ('未开始', 'Not started'),
      TaskStatusKind.unconfirmed: ('未确认', 'Unconfirmed'),
    };
    for (final e in labels.entries) {
      expect(statusKindLabel(e.key, zh), e.value.$1);
      expect(statusKindLabel(e.key, en), e.value.$2);
    }
  });
}
