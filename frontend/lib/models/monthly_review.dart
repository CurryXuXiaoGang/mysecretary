/// 一个月的复盘。数字都是服务端算好的，手机上不另算
class MonthlyReview {
  const MonthlyReview({
    required this.month,
    required this.previousMonth,
    required this.nextMonth,
    required this.total,
    required this.periods,
    required this.postponed,
    required this.goals,
    required this.goalCounts,
  });

  final DateTime month;

  /// 能翻到的月份；没有可翻的为空
  final DateTime? previousMonth;
  final DateTime? nextMonth;
  final ReviewCount total;
  final List<({ReviewPeriod period, ReviewCount count})> periods;
  final List<PostponedTask> postponed;

  /// 这个月到期的目标，服务端排好序，最多 20 个
  final List<ReviewGoal> goals;

  /// 个数连没列出来的也算上，所以不能数 [goals]
  final ({int total, int achieved, int unconfirmed}) goalCounts;

  /// 后面没有可翻的月份，看的就是当月
  bool get isNow => nextMonth == null;

  factory MonthlyReview.fromJson(Map<String, dynamic> json) => MonthlyReview(
        month: _month(json['month'] as String),
        previousMonth: _monthOrNull(json['previousMonth'] as String?),
        nextMonth: _monthOrNull(json['nextMonth'] as String?),
        total: ReviewCount.fromJson(json),
        periods: [
          for (final item in (json['periods'] as List).cast<Map<String, dynamic>>())
            // 不认识的时段跳过：以后服务端加了分组，旧版 App 照样能打开
            if (ReviewPeriod.values.asNameMap()[item['period']] case final period?)
              (period: period, count: ReviewCount.fromJson(item)),
        ],
        postponed: [
          for (final item in (json['postponed'] as List).cast<Map<String, dynamic>>()) PostponedTask.fromJson(item),
        ],
        // 旧服务端没有 goals 和 goalCounts：当作没有目标
        goals: [
          for (final item in (json['goals'] as List? ?? const []).cast<Map<String, dynamic>>())
            // 和时段一样，不认识的结果跳过那一个
            if (GoalOutcome.values.asNameMap()[item['outcome']] case final outcome?) ReviewGoal._fromJson(item, outcome),
        ],
        goalCounts: _goalCounts(json['goalCounts'] as Map<String, dynamic>?),
      );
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
  });

  final String id;
  final String title;

  /// 1 年、2 月、3 周
  final int level;

  /// 哪天到期
  final DateTime due;
  final GoalOutcome outcome;

  /// 没做到的原因；别的结果为空
  final String? note;

  factory ReviewGoal._fromJson(Map<String, dynamic> json, GoalOutcome outcome) => ReviewGoal(
        id: json['id'] as String,
        title: json['title'] as String,
        level: json['level'] as int,
        due: DateTime.parse(json['periodEnd'] as String),
        outcome: outcome,
        note: json['note'] as String?,
      );
}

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

DateTime _month(String month) => DateTime.parse('$month-01');
DateTime? _monthOrNull(String? month) => month == null ? null : _month(month);
