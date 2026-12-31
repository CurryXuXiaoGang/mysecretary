// 练习计划：一份分几段，一段几项练习。形状和插件包里的 plan 一样

/// 一项练习
class PracticeDraft {
  String title;
  int timesPerWeek;
  int minutes;
  /// 怎么练，可以不写
  String howTo;

  PracticeDraft({this.title = '', this.timesPerWeek = 3, this.minutes = 20, this.howTo = ''});

  factory PracticeDraft.fromJson(Map<String, dynamic> json) => PracticeDraft(
        title:        json['title']        as String? ?? '',
        timesPerWeek: json['timesPerWeek'] as int?    ?? 3,
        minutes:      json['minutes']      as int?    ?? 20,
        howTo:        json['howTo']        as String? ?? '',
      );

  Map<String, dynamic> toJson() => {
        'title':        title,
        'timesPerWeek': timesPerWeek,
        'minutes':      minutes,
        if (howTo.isNotEmpty) 'howTo': howTo,
      };
}

/// 一段：练几周、练哪几项、练到什么程度
class PlanStageDraft {
  String name;
  int weeks;
  String outcome;
  List<PracticeDraft> practices;

  PlanStageDraft({this.name = '', this.weeks = 4, this.outcome = '', List<PracticeDraft>? practices})
      : practices = practices ?? [PracticeDraft()];

  factory PlanStageDraft.fromJson(Map<String, dynamic> json) => PlanStageDraft(
        name:    json['name']    as String? ?? '',
        weeks:   json['weeks']   as int?    ?? 4,
        outcome: json['outcome'] as String? ?? '',
        practices: _listOf(json['practices'], PracticeDraft.fromJson),
      );

  /// 这一段一周一共练几次
  int get timesPerWeek => practices.fold(0, (sum, p) => sum + p.timesPerWeek);

  Map<String, dynamic> toJson() => {
        'name':      name,
        'weeks':     weeks,
        'outcome':   outcome,
        'practices': practices.map((p) => p.toJson()).toList(),
      };
}

/// 缺省是空的一段，自己写就从这一段写起
class PlanDraft {
  /// 想开始时对秘书说的那句话
  String start;
  List<PlanStageDraft> stages;

  PlanDraft({this.start = '', List<PlanStageDraft>? stages}) : stages = stages ?? [PlanStageDraft()];

  /// 一份新的，改它不影响这一份
  PlanDraft copy() => PlanDraft.fromJson(toJson());

  factory PlanDraft.fromJson(Map<String, dynamic> json) => PlanDraft(
        start: json['start'] as String? ?? '',
        stages: _listOf(json['stages'], PlanStageDraft.fromJson),
      );

  int get totalWeeks => stages.fold(0, (sum, s) => sum + s.weeks);

  Map<String, dynamic> toJson() => {
        'start':  start,
        'stages': stages.map((s) => s.toJson()).toList(),
      };
}

/// 没给的、空的都是 null，用缺省的那一份：一份计划至少一段，一段至少一项
List<T>? _listOf<T>(Object? json, T Function(Map<String, dynamic> json) read) {
  final list = json as List<dynamic>? ?? const [];
  return list.isEmpty ? null : list.map((e) => read(e as Map<String, dynamic>)).toList();
}
