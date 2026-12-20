import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_localizations.dart';
import 'package:mysecretary/models/task.dart';
import 'support/task_fixtures.dart';

void main() {
  final zh = lookupAppLocalizations(const Locale('zh'));
  final en = lookupAppLocalizations(const Locale('en'));

  test('层级名', () {
    final expected = {1: ('年', 'Year'), 2: ('月', 'Month'), 3: ('周', 'Week'), 4: ('日', 'Day')};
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
