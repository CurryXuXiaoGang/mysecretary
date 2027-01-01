/// 内置大类的键，固定顺序。大类除了这些，还可以是用户自己起的名字
const reviewMajors = ['work', 'growth', 'health', 'mind', 'family', 'social', 'finance', 'chores', 'leisure', 'other'];

/// 一期里打勾的事花在哪
class CategoryView {
  const CategoryView({
    required this.count,
    required this.minutes,
    required this.untimed,
    required this.pending,
    required this.estimatedPoints,
    required this.goals,
    required this.others,
    required this.categories,
    required this.majors,
    required this.subs,
    required this.shared,
  });

  /// 同时算在几个目标里的有几件
  final int shared;

  /// 合计几件、多少分钟
  final int count, minutes;

  /// 没写时长的件数
  final int untimed;

  /// 再点「AI 归类」会处理的件数
  final int pending;

  /// 归完这些大约扣几点
  final int estimatedPoints;

  /// 按目标看：先目标组，再没有目标的事按大类
  final List<CategoryGroup> goals, others;

  /// 全部的事按大类
  final List<CategoryGroup> categories;

  /// 用户已有的自定义大类
  final List<String> majors;

  /// 各大类已有的小类
  final Map<String, List<String>> subs;

  factory CategoryView.fromJson(Map<String, dynamic> json) {
    final total = json['total'] as Map<String, dynamic>;
    List<CategoryGroup> groups(String key) =>
        [for (final g in json[key] as List) CategoryGroup.fromJson(g as Map<String, dynamic>)];
    return CategoryView(
      count: total['count'] as int,
      minutes: total['minutes'] as int,
      shared: json['shared'] as int? ?? 0, // 旧服务端没有这一项
      untimed: total['untimed'] as int,
      pending: json['pending'] as int,
      estimatedPoints: (json['estimatedPoints'] as num).ceil(),
      goals: groups('goals'),
      others: groups('others'),
      categories: groups('categories'),
      majors: (json['majors'] as List).cast<String>(),
      subs: {
        for (final MapEntry(:key, :value) in (json['subs'] as Map<String, dynamic>).entries)
          key: (value as List).cast<String>(),
      },
    );
  }
}

/// 一个目标，或一个大类
class CategoryGroup {
  const CategoryGroup({
    required this.goalId,
    required this.title,
    required this.level,
    required this.major,
    required this.count,
    required this.minutes,
    required this.items,
  });

  /// 目标组才有 [goalId]、[title]、[level]
  final String? goalId, title;
  final int? level;

  /// 大类组的大类：内置的键或自定义的名字；空是还没归类
  final String? major;
  final int count, minutes;
  final List<CategoryItem> items;

  factory CategoryGroup.fromJson(Map<String, dynamic> json) => CategoryGroup(
        goalId: json['goalId'] as String?,
        title: json['title'] as String?,
        level: json['level'] as int?,
        major: json['major'] as String?,
        count: json['count'] as int,
        minutes: json['minutes'] as int,
        items: [for (final i in json['items'] as List) CategoryItem.fromJson(i as Map<String, dynamic>)],
      );
}

/// 同一组里同名的事合成的一行
class CategoryItem {
  const CategoryItem({
    required this.title,
    required this.count,
    required this.minutes,
    required this.major,
    required this.sub,
    required this.taskIds,
    required this.goal,
    required this.goalCount,
    required this.sameName,
  });

  final String title;
  final int count, minutes;
  final String? major, sub;
  final List<String> taskIds;
  final ({String goalId, String title, bool guessed})? goal;

  /// 算在几个目标里，[goal] 是第一个
  final int goalCount;

  /// 改分类时一起改的同名事情有几件
  final int sameName;

  factory CategoryItem.fromJson(Map<String, dynamic> json) {
    final goal = json['goal'] as Map<String, dynamic>?;
    return CategoryItem(
      title: json['title'] as String,
      count: json['count'] as int,
      minutes: json['minutes'] as int,
      major: json['major'] as String?,
      sub: json['sub'] as String?,
      taskIds: (json['taskIds'] as List).cast<String>(),
      sameName: json['sameName'] as int,
      goalCount: json['goalCount'] as int? ?? 0, // 旧服务端没有这一项
      goal: goal == null
          ? null
          : (goalId: goal['goalId'] as String, title: goal['title'] as String, guessed: goal['guessed'] as bool),
    );
  }
}
