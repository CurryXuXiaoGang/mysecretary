/// 一个月的复盘。数字都是服务端算好的，手机上不另算
class MonthlyReview {
  const MonthlyReview({
    required this.month,
    required this.previousMonth,
    required this.nextMonth,
    required this.total,
    required this.periods,
    required this.postponed,
  });

  final DateTime month;

  /// 能翻到的月份；没有可翻的为空
  final DateTime? previousMonth;
  final DateTime? nextMonth;
  final ReviewCount total;
  final List<({ReviewPeriod period, ReviewCount count})> periods;
  final List<PostponedTask> postponed;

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
      );
}

enum ReviewPeriod { morning, afternoon, evening, untimed }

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

DateTime _month(String month) => DateTime.parse('$month-01');
DateTime? _monthOrNull(String? month) => month == null ? null : _month(month);
