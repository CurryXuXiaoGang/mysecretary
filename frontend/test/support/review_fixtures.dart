/// 目标和 openspec/changes/add-review-goals-and-advice/mockups/review-app.html 里举例的一样；
/// 各时段和延期的任务，那份原型没画，和 archive/2026-12-30-add-review-page/mockups/review-page.html 的一样
Map<String, dynamic> reviewJson() => {
      'view': 'month',
      'period': '2026-12',
      'start': '2026-12-01',
      'end': '2026-12-31',
      'previous': '2026-11',
      'next': null,
      'planned': 42,
      'done': 27,
      'percent': 64,
      'periods': [
        {'period': 'morning', 'planned': 11, 'done': 9, 'percent': 81},
        {'period': 'afternoon', 'planned': 18, 'done': 11, 'percent': 61},
        {'period': 'evening', 'planned': 10, 'done': 4, 'percent': 40},
        {'period': 'untimed', 'planned': 3, 'done': 3, 'percent': 100},
      ],
      'postponed': [
        {'id': '7', 'title': '跑步', 'date': '2026-12-25', 'postponeCount': 2, 'done': false},
        {'id': '8', 'title': '整理报销', 'date': '2026-12-25', 'postponeCount': 1, 'done': true},
      ],
      'goals': [
        reviewGoalJson('31', '读完 12 本书', 'ongoing', level: 1),
        reviewGoalJson('32', '写完季度总结', 'achieved', due: '2026-12-20'),
        reviewGoalJson('33', '每周跑步 2 次', 'missed', due: '2026-12-20', note: '加班太多'),
        reviewGoalJson('34', '整理家里的照片', 'unconfirmed', due: '2026-12-25'),
      ],
      'goalCounts': {'total': 4, 'achieved': 1, 'unconfirmed': 1},
    };

Map<String, dynamic> reviewGoalJson(
  String id,
  String title,
  String outcome, {
  int level = 2,
  String due = '2026-12-31',
  String? note,
  bool split = true,
  int practices = 0,
}) =>
    {
      'id': id,
      'title': title,
      'level': level,
      'periodStart': '2026-12-01',
      'periodEnd': due,
      'outcome': outcome,
      'note': note,
      'split': split,
      'practices': practices,
    };

/// 11 月：没有可以复盘的任务，也没有目标，能翻回 12 月
Map<String, dynamic> emptyReviewJson() => {
      'view': 'month',
      'period': '2026-11',
      'start': '2026-11-01',
      'end': '2026-11-30',
      'previous': null,
      'next': '2026-12',
      'planned': 0,
      'done': 0,
      'percent': null,
      'periods': <Object>[],
      'postponed': <Object>[],
      'goals': <Object>[],
      'goalCounts': {'total': 0, 'achieved': 0, 'unconfirmed': 0},
    };

/// 存着的一份建议，一行一条，也照原型
Map<String, dynamic> adviceJson({
  String text = '早上的安排打勾了八成，晚上只有四成。重要的事尽量放到早上。\n'
      '跑步延期了 2 次，你说是加班太多。下个月先定每周 1 次，放在周末早上，跑稳了再加。\n'
      '照片一直没空整理，改成每周六早上 20 分钟，一次只整理一个月的。',
  String writtenAt = '2026-12-27T10:00:00.000Z',
  bool outdated = false,
}) =>
    {'text': text, 'writtenAt': writtenAt, 'outdated': outdated};
