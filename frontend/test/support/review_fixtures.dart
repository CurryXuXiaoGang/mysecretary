/// 和 openspec/changes/archive/2026-12-30-add-review-page/mockups/review-page.html 里举例的数字一样
Map<String, dynamic> reviewJson() => {
      'month': '2026-12',
      'previousMonth': '2026-11',
      'nextMonth': null,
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
    };

/// 11 月：没有可以复盘的任务，能翻回 12 月
Map<String, dynamic> emptyReviewJson() => {
      'month': '2026-11',
      'previousMonth': null,
      'nextMonth': '2026-12',
      'planned': 0,
      'done': 0,
      'percent': null,
      'periods': <Object>[],
      'postponed': <Object>[],
    };
