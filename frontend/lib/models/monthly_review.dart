/// 一期（周、月、季、年）的复盘。数字都是服务端算好的，手机上不另算
class PeriodReview {
  const PeriodReview({
    required this.view,
    required this.period,
    required this.previous,
    required this.next,
    required this.total,
    required this.periods,
    required this.postponed,
    required this.goals,
    required this.goalCounts,
    required this.overdueGoals,
    required this.overdueCount,
    required this.laterGoals,
    required this.laterCount,
    required this.current,
    this.future = false,
    this.goalTree,
  });

  final ReviewView view;

  /// 周期编号：周 2026W53、月 2026-12、季 2026-Q4、年 2026
  final String period;

  /// 能翻到的周期；没有可翻的为空
  final String? previous;
  final String? next;
  final ReviewCount total;
  final List<({ReviewPeriod period, ReviewCount count})> periods;
  final List<PostponedTask> postponed;

  /// 这一期到期的目标，服务端排好序，最多 20 个
  final List<ReviewGoal> goals;

  /// 个数连没列出来的也算上，所以不能数 [goals]
  final ({int total, int achieved, int unconfirmed}) goalCounts;

  /// 之前到期还没结果的、以后到期的：只有当前这一期有，各最多列 20 个
  final List<ReviewGoal> overdueGoals;
  final int overdueCount;
  final List<ReviewGoal> laterGoals;
  final int laterCount;

  /// 今天在这一期里
  final bool current;

  /// 这一期还没开始
  final bool future;

  /// 分层的目标；发版间隙的旧服务端不给
  final GoalTree? goalTree;

  factory PeriodReview.fromJson(Map<String, dynamic> json) {
    final period = json['period'] as String;
    return PeriodReview(
      view: ReviewView.of(period),
      period: period,
      previous: json['previous'] as String?,
      next: json['next'] as String?,
      total: ReviewCount.fromJson(json),
      periods: [
        for (final item in (json['periods'] as List).cast<Map<String, dynamic>>())
          // 不认识的时段跳过：以后服务端加了分组，旧版 App 照样能打开
          if (ReviewPeriod.values.asNameMap()[item['period']] case final name?)
            (period: name, count: ReviewCount.fromJson(item)),
      ],
      postponed: [
        for (final item in (json['postponed'] as List).cast<Map<String, dynamic>>()) PostponedTask.fromJson(item),
      ],
      goals: _goals(json['goals']),
      goalCounts: _goalCounts(json['goalCounts'] as Map<String, dynamic>?),
      overdueGoals: _goals(json['overdueGoals']),
      overdueCount: json['overdueCount'] as int? ?? 0,
      laterGoals: _goals(json['laterGoals']),
      laterCount: json['laterCount'] as int? ?? 0,
      current: json['current'] as bool? ?? json['next'] == null,
      future: json['future'] as bool? ?? false,
      goalTree: switch (json['goalTree']) {
        final Map<String, dynamic> tree => GoalTree.fromJson(tree),
        _ => null,
      },
    );
  }
}

/// 这一期到期的本级目标（下面带着下一级），和没算进任何一张卡片的下一级目标。个数都是服务端数的
class GoalTree {
  const GoalTree({
    required this.goals,
    required this.total,
    required this.achieved,
    required this.unconfirmed,
    required this.standalone,
    required this.standaloneTotal,
  });

  final List<ReviewGoal> goals;
  final int total;
  final int achieved;
  final int unconfirmed;
  final List<ReviewGoal> standalone;
  final int standaloneTotal;

  factory GoalTree.fromJson(Map<String, dynamic> json) {
    final counts = _goalCounts(json);
    return GoalTree(
      goals: _goals(json['goals']),
      total: counts.total,
      achieved: counts.achieved,
      unconfirmed: counts.unconfirmed,
      standalone: _goals(json['standalone']),
      standaloneTotal: json['standaloneTotal'] as int? ?? 0,
    );
  }
}

/// 算在某个目标里的更小目标
class ChildGoal {
  const ChildGoal({required this.id, required this.title, required this.level, required this.outcome, required this.period, required this.periodEnd});

  final String id;
  final String title;
  final int level;
  final GoalOutcome outcome;

  /// 它到期日所在的本级那一期：2027-Q1、2027-01、2027W02
  final String period;

  /// 它的到期日
  final DateTime periodEnd;
}

List<ChildGoal> _children(dynamic list) => [
      for (final item in (list as List? ?? const []).cast<Map<String, dynamic>>())
        if (GoalOutcome.values.asNameMap()[item['outcome']] case final outcome?)
          ChildGoal(
            id: item['id'] as String,
            title: item['title'] as String,
            level: item['level'] as int,
            outcome: outcome,
            period: item['period'] as String,
            periodEnd: DateTime.parse(item['periodEnd'] as String),
          ),
    ];

/// 这一周的周一。1 月 4 日总在第 1 周
DateTime weekMonday(String period) {
  final year = int.parse(period.substring(0, 4));
  return DateTime(year, 1, 4 - (DateTime(year, 1, 4).weekday - 1) + (int.parse(period.substring(5)) - 1) * 7);
}

enum ReviewView {
  week,
  month,
  quarter,
  year;

  static ReviewView of(String period) => period.contains('W')
      ? week
      : period.contains('Q')
          ? quarter
          : period.contains('-')
              ? month
              : year;
}

enum ReviewPeriod { morning, afternoon, evening, untimed }

/// 达成了、没做到、还没确认、进行中
enum GoalOutcome { achieved, missed, unconfirmed, ongoing }

class ReviewGoal {
  const ReviewGoal({
    required this.id,
    required this.title,
    required this.level,
    required this.due,
    required this.outcome,
    required this.note,
    this.split = true,
    this.practices = 0,
    this.upper,
    this.children = const [],
    this.skipped = const [],
  });

  final String id;
  final String title;

  /// 1 年、5 季、2 月、3 周
  final int level;

  /// 哪天到期
  final DateTime due;
  final GoalOutcome outcome;

  /// 没做到的原因；别的结果为空
  final String? note;

  /// false 是不拆任务
  final bool split;

  /// 记成没做到会一起删掉几次练习
  final int practices;

  /// 算在哪个更大的目标里、下一级、直接算在它里面的更小级别：只有分层列表里的带着
  final ({String id, String title})? upper;
  final List<ChildGoal> children;
  final List<ChildGoal> skipped;

  /// 在这一页记上结果以后的样子：[note] 不给是保留原来的原因，给空的是清掉。和服务端一样
  ReviewGoal marked(int status, String? note) => ReviewGoal(
        id: id,
        title: title,
        level: level,
        due: due,
        outcome: switch (status) {
          2 => GoalOutcome.achieved,
          4 => GoalOutcome.missed,
          _ => GoalOutcome.unconfirmed,
        },
        note: status != 4 ? null : (note == null ? this.note : (note.isEmpty ? null : note)),
        split: split,
        practices: status == 4 ? 0 : practices,
      );

  factory ReviewGoal._fromJson(Map<String, dynamic> json, GoalOutcome outcome) => ReviewGoal(
        id: json['id'] as String,
        title: json['title'] as String,
        level: json['level'] as int,
        due: DateTime.parse(json['periodEnd'] as String),
        outcome: outcome,
        note: json['note'] as String?,
        split: json['split'] as bool? ?? true,
        practices: json['practices'] as int? ?? 0,
        upper: switch (json['upper']) {
          final Map<String, dynamic> upper => (id: upper['id'] as String, title: upper['title'] as String),
          _ => null,
        },
        children: _children(json['children']),
        skipped: _children(json['skipped']),
      );
}

List<ReviewGoal> _goals(dynamic list) => [
      for (final item in (list as List? ?? const []).cast<Map<String, dynamic>>())
        // 和时段一样，不认识的结果跳过那一个
        if (GoalOutcome.values.asNameMap()[item['outcome']] case final outcome?) ReviewGoal._fromJson(item, outcome),
    ];

class ReviewCount {
  const ReviewCount({required this.planned, required this.done, required this.percent});

  final int planned;
  final int done;

  /// 没有计入的任务时为空
  final int? percent;

  factory ReviewCount.fromJson(Map<String, dynamic> json) =>
      ReviewCount(planned: json['planned'] as int, done: json['done'] as int, percent: json['percent'] as int?);
}

class PostponedTask {
  const PostponedTask({
    required this.id,
    required this.title,
    required this.date,
    required this.postponeCount,
    required this.done,
  });

  final String id;
  final String title;

  /// 最初定在哪天
  final DateTime date;
  final int postponeCount;
  final bool done;

  factory PostponedTask.fromJson(Map<String, dynamic> json) => PostponedTask(
        id: json['id'] as String,
        title: json['title'] as String,
        date: DateTime.parse(json['date'] as String),
        postponeCount: json['postponeCount'] as int,
        done: json['done'] as bool,
      );
}

({int total, int achieved, int unconfirmed}) _goalCounts(Map<String, dynamic>? json) => (
      total: json?['total'] as int? ?? 0,
      achieved: json?['achieved'] as int? ?? 0,
      unconfirmed: json?['unconfirmed'] as int? ?? 0,
    );
