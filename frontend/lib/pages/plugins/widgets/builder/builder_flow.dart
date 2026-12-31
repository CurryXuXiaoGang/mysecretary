import 'package:flutter/foundation.dart' show listEquals;
import 'package:flutter/widgets.dart' show Locale;
import '../../../../l10n/app_localizations.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../models/recipe_plan_draft.dart';

// 新建、编辑插件的流程：每类用途有哪几步、每一步查什么、替用户填什么、按结构认出是哪类用途。
// 都是不依赖界面的函数；加一类用途时在这里加它的步骤，再写那几步的界面

/// 第一步"选用途"不在里面；more 是"更多设置"那一页
enum BuilderStep {
  logSetup,
  logTalk,
  logDaily,
  logRemind,
  dailySetup,
  dailyContent,
  writeSetup,
  writeTalk,
  inboxSetup,
  remindSetup,
  remindTime,
  planWish,
  planStages,
  result,
  more,
}

/// 选完用途之后的几步，最后一步都是"建好以后是这样"
List<BuilderStep> stepsOf(PurposeKind kind) => switch (kind) {
      PurposeKind.log => const [
          BuilderStep.logSetup,
          BuilderStep.logTalk,
          BuilderStep.logDaily,
          BuilderStep.logRemind,
          BuilderStep.result,
        ],
      PurposeKind.daily => const [BuilderStep.dailySetup, BuilderStep.dailyContent, BuilderStep.result],
      PurposeKind.write => const [BuilderStep.writeSetup, BuilderStep.writeTalk, BuilderStep.result],
      PurposeKind.inbox => const [BuilderStep.inboxSetup, BuilderStep.result],
      PurposeKind.remind => const [BuilderStep.remindSetup, BuilderStep.remindTime, BuilderStep.result],
      PurposeKind.practice => const [BuilderStep.planWish, BuilderStep.planStages, BuilderStep.result],
    };

/// 按结构认出是哪类用途；这几步表达不了的（混着搭过的）返回 null，用"更多设置"改
PurposeKind? purposeOf(RecipeDraft d) {
  if (d.plan != null) return _nothingBesides(d) && !d.remindOn ? PurposeKind.practice : null;
  final actions = d.abilities.map((a) => a.action).toList();
  bool does(List<RecipeAction> want) => listEquals(actions, want);
  final showsRecords = d.hasRecord && d.page == RecipePageShow.records;

  if (showsRecords &&
      does(const [RecipeAction.addRecord, RecipeAction.showRecent]) &&
      (d.daily == RecipeDailySource.none || d.daily == RecipeDailySource.recordsSummary)) {
    return PurposeKind.log;
  }
  if (d.remindOn) return _nothingBesides(d) ? PurposeKind.remind : null;
  if (showsRecords &&
      does(const [RecipeAction.addRecord, RecipeAction.suggestTasks]) &&
      d.abilities[1].recentDays > 0 &&
      d.fields.length == 1 &&
      d.fields.first.type == RecipeFieldType.text &&
      d.daily == RecipeDailySource.none) {
    return PurposeKind.inbox;
  }
  if (d.hasRecord) return null;
  if (does(const [RecipeAction.askModel]) &&
      d.daily == RecipeDailySource.none &&
      d.page == RecipePageShow.none) {
    return PurposeKind.write;
  }
  final ownLines = d.daily == RecipeDailySource.pool && d.page == RecipePageShow.pool;
  final aiLines = d.daily == RecipeDailySource.model && d.page == RecipePageShow.none;
  return actions.isEmpty && (ownLines || aiLines) ? PurposeKind.daily : null;
}

/// 除了提醒和计划，别的都没有
bool _nothingBesides(RecipeDraft d) =>
    !d.hasRecord && d.abilities.isEmpty && d.daily == RecipeDailySource.none && d.page == RecipePageShow.none;

/// 什么都还没有：按周练习写好计划之前就是这样，purposeOf 认不出来
bool isBlank(RecipeDraft d) => d.plan == null && !d.remindOn && _nothingBesides(d);

// ─── 每一步的检查 ─────────────────────────────────────────────────────────────

/// 哪里没填、哪里不对；怎么说见 builder_texts.dart
enum BuilderProblem {
  name,
  glyph,
  intro,
  fields,
  /// 要用到记过的内容，却选了不记东西
  saves,
  fieldLabel,
  options,
  talk,
  prompt,
  pool,
  pageText,
  /// 秘书会做的事、每天一张、点开看到的内容、到点提醒、练习计划，一样都没有
  nothing,
  tooLong,
  duplicate,
  tooMany,
  tooFewOptions,
  tooManyOptions,
  optionTooLong,
  optionDuplicate,
  /// 已经有记录，原来的选项被删改了
  optionLocked,
  tooManyLines,
  lineTooLong,
  tooManyAbilities,
  pagePool,
  remindTime,
  remindDay,
  remindText,
  tooManyTimes,
  /// 还没让 AI 起草，也没自己写
  planMissing,
  planStageName,
  planPractice,
  planOutcome,
  /// 一段里各项练习加起来，一周太多次
  planTooOften,
  /// 各段加起来太多周
  planTooLong,
}

class StepIssue {
  const StepIssue(this.path, this.problem, {this.missing = false, this.max});

  /// 和后端 issues 的 path 同一种写法，比如 record.fields.0.label
  final String path;
  final BuilderProblem problem;
  /// 真：还没填，写在按钮上方；假：填得不对，标在那一处下面
  final bool missing;
  final int? max;
}

/// 这一步的全部问题；没有问题才能点下一步。上限从 GET /plugins/builder 来，language 是插件的语言；
/// recorded 是已经有记录的插件编辑前要记的几项，那几项的选项只能加
List<StepIssue> issuesOf(
  BuilderStep step,
  RecipeDraft draft,
  Map<String, int> limits,
  String language, {
  List<RecipeFieldDraft> recorded = const [],
}) {
  final check = _Checker(draft, limits, language, recorded);
  switch (step) {
    case BuilderStep.logSetup:
      check
        ..basics()
        ..fields();
    case BuilderStep.logTalk || BuilderStep.writeTalk:
      check.talk();
    case BuilderStep.dailySetup:
      check.basics();
    case BuilderStep.dailyContent:
      check.daily();
    case BuilderStep.writeSetup:
      check
        ..basics()
        ..prompts();
    case BuilderStep.inboxSetup:
      check
        ..basics()
        ..talk();
    case BuilderStep.logRemind:
      check
        ..remindWhen()
        ..remindText();
    case BuilderStep.remindSetup:
      check
        ..basics()
        ..remindText();
    case BuilderStep.remindTime:
      check.remindWhen();
    case BuilderStep.planWish:
      check.hasPlan();
    case BuilderStep.planStages:
      check
        ..basics()
        ..plan();
    case BuilderStep.more:
      check
        ..basics()
        ..fields()
        ..abilities()
        ..daily()
        ..page()
        ..remindWhen()
        ..remindText()
        ..plan();
    case BuilderStep.logDaily || BuilderStep.result:
      break;
  }
  return check.issues;
}

class _Checker {
  _Checker(this.d, this.limits, this.language, this.recorded);

  final RecipeDraft d;
  final Map<String, int> limits;
  final String language;
  final List<RecipeFieldDraft> recorded;
  final List<StepIssue> issues = [];

  void _missing(String path, BuilderProblem problem) => issues.add(StepIssue(path, problem, missing: true));
  void _wrong(String path, BuilderProblem problem, [int? max]) => issues.add(StepIssue(path, problem, max: max));

  void _text(String path, String value, String limit, BuilderProblem missing) {
    final text = value.trim();
    if (text.isEmpty) {
      _missing(path, missing);
    } else if (text.length > (limits[limit] ?? text.length)) {
      _wrong(path, BuilderProblem.tooLong, limits[limit]);
    }
  }

  bool _over(int count, String limit) => count > (limits[limit] ?? count);

  void basics() {
    _text('name', d.name, 'name', BuilderProblem.name);
    final glyphOk = language == 'zh' ? RegExp(r'^[\u4e00-\u9fff]$') : RegExp(r'^[A-Z]{1,2}$');
    if (d.glyph.isEmpty) {
      _missing('icon.glyph', BuilderProblem.glyph);
    } else if (!glyphOk.hasMatch(d.glyph)) {
      _wrong('icon.glyph', BuilderProblem.glyph);
    }
    _text('intro', d.intro, language == 'zh' ? 'introZh' : 'introEn', BuilderProblem.intro);
  }

  void fields() {
    if (!d.hasRecord) return;
    if (d.fields.isEmpty) return _missing('record.fields', BuilderProblem.fields);
    if (_over(d.fields.length, 'fields')) return _wrong('record.fields', BuilderProblem.tooMany, limits['fields']);
    final seen = <String>{};
    for (final (i, f) in d.fields.indexed) {
      final path = 'record.fields.$i';
      _text('$path.label', f.label, 'fieldLabel', BuilderProblem.fieldLabel);
      if (f.label.trim().isNotEmpty && !seen.add(f.label.trim())) _wrong('$path.label', BuilderProblem.duplicate);
      if (f.type == RecipeFieldType.number && _over(f.unit.trim().length, 'unit')) {
        _wrong('$path.unit', BuilderProblem.tooLong, limits['unit']);
      }
      if (f.type == RecipeFieldType.choice) {
        final before = recorded.where((r) => f.key != null && r.key == f.key).firstOrNull?.options ?? const [];
        if (before.every(f.options.contains)) {
          _options('$path.options', f.options);
        } else {
          _wrong('$path.options', BuilderProblem.optionLocked);
        }
      }
    }
  }

  void _options(String path, List<String> options) {
    if (options.isEmpty) return _missing(path, BuilderProblem.options);
    if (options.length < 2) return _wrong(path, BuilderProblem.tooFewOptions, limits['options']);
    if (_over(options.length, 'options')) return _wrong(path, BuilderProblem.tooManyOptions, limits['options']);
    if (options.any((o) => _over(o.length, 'optionLabel'))) {
      return _wrong(path, BuilderProblem.optionTooLong, limits['optionLabel']);
    }
    if (options.toSet().length < options.length) _wrong(path, BuilderProblem.optionDuplicate);
  }

  void talk() {
    for (final (i, a) in d.abilities.indexed) {
      _talkOf(i, a);
    }
  }

  void _talkOf(int i, RecipeAbilityDraft a) {
    // 以前建的插件写的是"秘书什么时候用"，没有例句也行
    if (a.example.trim().isEmpty && a.when.trim().isNotEmpty) return;
    _text('abilities.$i.example', a.example, 'example', BuilderProblem.talk);
  }

  void prompts() {
    for (final (i, a) in d.abilities.indexed) {
      _promptOf(i, a);
    }
  }

  void _promptOf(int i, RecipeAbilityDraft a) {
    if (a.action == RecipeAction.askModel || a.action == RecipeAction.suggestTasks) {
      _text('abilities.$i.prompt', a.prompt, 'prompt', BuilderProblem.prompt);
    }
  }

  void abilities() {
    if (_over(d.abilities.length, 'abilities')) {
      return _wrong('abilities', BuilderProblem.tooManyAbilities, limits['abilities']);
    }
    for (final (i, a) in d.abilities.indexed) {
      final usesRecords = a.action == RecipeAction.addRecord || a.action == RecipeAction.showRecent;
      if (usesRecords && !d.hasRecord) _missing('abilities.$i.action', BuilderProblem.saves);
      if (_over(a.when.trim().length, 'when')) _wrong('abilities.$i.when', BuilderProblem.tooLong, limits['when']);
      _talkOf(i, a);
      _promptOf(i, a);
    }
  }

  void daily() {
    switch (d.daily) {
      case RecipeDailySource.none:
        break;
      case RecipeDailySource.recordsSummary:
        if (!d.hasRecord) _missing('daily.source', BuilderProblem.saves);
      case RecipeDailySource.model:
        _text('daily.prompt', d.dailyPrompt, 'prompt', BuilderProblem.prompt);
      case RecipeDailySource.pool:
        if (d.pool.isEmpty) return _missing('daily.pool', BuilderProblem.pool);
        if (_over(d.pool.length, 'pool')) return _wrong('daily.pool', BuilderProblem.tooManyLines, limits['pool']);
        final long = d.pool.indexWhere((line) => _over(line.length, 'poolItem'));
        if (long >= 0) _wrong('daily.pool.$long', BuilderProblem.lineTooLong, limits['poolItem']);
    }
  }

  void page() {
    switch (d.page) {
      case RecipePageShow.none:
        if (d.abilities.isEmpty && d.daily == RecipeDailySource.none && !d.remindOn && d.plan == null) {
          _missing('abilities', BuilderProblem.nothing);
        }
      case RecipePageShow.records:
        if (!d.hasRecord) _missing('page.show', BuilderProblem.saves);
      case RecipePageShow.pool:
        if (d.daily != RecipeDailySource.pool) _wrong('page.show', BuilderProblem.pagePool);
      case RecipePageShow.text:
        _text('page.text', d.pageText, 'pageText', BuilderProblem.pageText);
    }
  }

  void remindWhen() {
    if (!d.remindOn) return;
    if (d.remindTimes.isEmpty) {
      _missing('remind.times', BuilderProblem.remindTime);
    } else if (_over(d.remindTimes.length, 'remindTimes')) {
      _wrong('remind.times', BuilderProblem.tooManyTimes, limits['remindTimes']);
    }
    if (d.remindDays.isEmpty) _missing('remind.days', BuilderProblem.remindDay);
  }

  void remindText() {
    if (d.remindOn) _text('remind.text', d.remindText, 'remindText', BuilderProblem.remindText);
  }

  void hasPlan() {
    if (d.plan == null) _missing('plan', BuilderProblem.planMissing);
  }

  void plan() {
    final plan = d.plan;
    if (plan == null) return;
    final lang = language == 'zh' ? 'Zh' : 'En';
    for (final (i, stage) in plan.stages.indexed) {
      final path = 'plan.stages.$i';
      _text('$path.name', stage.name, 'planStageName$lang', BuilderProblem.planStageName);
      for (final (j, p) in stage.practices.indexed) {
        _text('$path.practices.$j.title', p.title, 'planPractice$lang', BuilderProblem.planPractice);
        if (_over(p.howTo.trim().length, 'planHowTo$lang')) {
          _wrong('$path.practices.$j.howTo', BuilderProblem.tooLong, limits['planHowTo$lang']);
        }
      }
      if (_over(stage.timesPerWeek, 'planTimes')) {
        _wrong('$path.practices', BuilderProblem.planTooOften, limits['planTimes']);
      }
      _text('$path.outcome', stage.outcome, 'planOutcome$lang', BuilderProblem.planOutcome);
    }
    if (_over(plan.totalWeeks, 'planTotalWeeks')) {
      _wrong('plan.stages', BuilderProblem.planTooLong, limits['planTotalWeeks']);
    }
    _text('plan.start', plan.start, 'example', BuilderProblem.talk);
  }
}

/// 后端返回的问题该回哪一步改：kind 是现在的内容属于哪类用途，这几步改不了的进"更多设置"。
/// 返回 null 表示和填的内容无关（已经建了 20 个），没有地方可改
BuilderStep? stepForPath(PurposeKind? kind, String path) {
  if (path == 'plugins') return null;
  if (kind == null) return BuilderStep.more;
  if (path == 'name' || path == 'intro' || path.startsWith('icon.')) {
    // 按周练习的第 2 步只问想练什么，名字在改计划那一步
    return kind == PurposeKind.practice ? BuilderStep.planStages : stepsOf(kind).first;
  }
  final talk = path.startsWith('abilities.') && path.endsWith('.example');
  return switch (kind) {
    PurposeKind.log when path.startsWith('record.') => BuilderStep.logSetup,
    PurposeKind.log when talk => BuilderStep.logTalk,
    PurposeKind.daily when path.startsWith('daily.') => BuilderStep.dailyContent,
    PurposeKind.write when path.endsWith('.prompt') => BuilderStep.writeSetup,
    PurposeKind.write when talk => BuilderStep.writeTalk,
    PurposeKind.inbox when talk => BuilderStep.inboxSetup,
    PurposeKind.log when path.startsWith('remind.') => BuilderStep.logRemind,
    PurposeKind.remind when path == 'remind.text' => BuilderStep.remindSetup,
    PurposeKind.remind when path.startsWith('remind.') => BuilderStep.remindTime,
    PurposeKind.practice when path.startsWith('plan.') => BuilderStep.planStages,
    _ => BuilderStep.more,
  };
}

// ─── 到点提醒 ───

const workdays = [1, 2, 3, 4, 5];
const everyDay = [1, 2, 3, 4, 5, 6, 7];

/// 哪几天：每天、工作日，别的都是自己选
enum RemindDays { every, workdays, custom }

RemindDays remindDaysOf(List<int> days) =>
    listEquals(days, everyDay) ? RemindDays.every : listEquals(days, workdays) ? RemindDays.workdays : RemindDays.custom;

/// 打开或关掉提醒。第一次打开先填好每天 21:00，要记东西的再填好一句问话；关掉再打开，改过的都还在。language 是插件的语言
void turnRemind(RecipeDraft d, bool on, String language) {
  d.remindOn = on;
  if (!on) return;
  if (d.remindTimes.isEmpty) d.remindTimes = ['21:00'];
  if (d.remindDays.isEmpty) d.remindDays = [...everyDay];
  if (d.remindText.trim().isEmpty) d.remindText = _remindLine(d, lookupAppLocalizations(Locale(language)));
}

/// 到点问的那句，按要记的第一项写；不记东西、还没写记什么时是空串
String _remindLine(RecipeDraft d, AppLocalizations l) {
  final item = d.fields.firstOrNull?.label.trim() ?? '';
  final name = d.name.trim();
  if (item.isEmpty) return '';
  return switch (d.fields.first.type) {
    RecipeFieldType.number => l.pluginBuilderAutoRemindNumber(item),
    RecipeFieldType.boolean => l.pluginBuilderAutoRemindBoolean(item),
    _ => name.isEmpty ? '' : l.pluginBuilderAutoRemind(name),
  };
}

/// 时间按先后排，重复的不加
void addRemindTime(RecipeDraft d, String time) => d.remindTimes = {...d.remindTimes, time}.toList()..sort();

void toggleRemindDay(RecipeDraft d, int day) => d.remindDays =
    (d.remindDays.contains(day) ? d.remindDays.where((x) => x != day).toList() : [...d.remindDays, day])..sort();

// ─── 练习计划 ───

/// 放一份空的计划，一段、里面一项练习；想开始时说的话按名字先写好。language 是插件的语言
void addPlan(RecipeDraft d, String language) =>
    d.plan = PlanDraft(start: _startLine(d, lookupAppLocalizations(Locale(language))));

/// 想开始时说的那句，按名字写；名字本来就以"练"开头的不再多一个"练"。还没有名字时是空串
String _startLine(RecipeDraft d, AppLocalizations l) {
  final name = d.name.trim();
  if (name.isEmpty) return '';
  // \u7ec3 就是"练"字
  return name.startsWith('\u7ec3') ? l.pluginBuilderAutoPlanStartShort(name) : l.pluginBuilderAutoPlanStart(name);
}

// ─── 代填 ─────────────────────────────────────────────────────────────────────

enum _Slot { glyph, intro, say, ask, remind, start }

/// 替用户配好图标上的字、简介、"自己定"的两句话、到点问的那句和想开始练时说的那句，随填的内容变；用户自己改过（包括清空）的那一处以后不再动。
/// 每个例子一份，example 是例子原来的草稿：例子特意写好的图标字和简介，名字和第一项没改时留着；说法和问话也留着；正好和按第一项写的一样的（中文"体重"的问话）跟着第一项变
class AutoFill {
  factory AutoFill(PurposeInfo purpose, String language, RecipeDraft example) {
    final auto = AutoFill._(purpose.kind, purpose.glyph, language, example);
    final values = auto._valuesOf(example);
    for (final slot in values.keys) {
      final own = _read(slot, example) ?? '';
      final always = slot == _Slot.glyph || slot == _Slot.intro;
      if (always || own.isEmpty || own == values[slot]) auto._filled[slot] = own;
    }
    return auto;
  }

  AutoFill._(this._kind, this._glyph, String language, RecipeDraft example)
      : _zh = language == 'zh',
        _l = lookupAppLocalizations(Locale(language)),
        _exampleName = example.name,
        _exampleItem = _firstItem(example),
        _exampleGlyph = example.glyph,
        _exampleIntro = example.intro,
        _exampleDaily = example.daily;

  /// 编辑时，以前写好的都算用户自己写的；只有简介，存着的正好是按这份计划写的，才接着归我们管，跟着周数和次数变。
  /// 没有要管的是 null。language 是插件的语言
  static AutoFill? editing(RecipeDraft draft, String language) {
    // 例子用空的：拿这份草稿当例子，名字没变时简介就一直是原来那句
    final auto = AutoFill._(PurposeKind.practice, '', language, RecipeDraft());
    if (draft.plan == null || draft.intro != auto._introOf(draft)) return null;
    return auto.._filled[_Slot.intro] = draft.intro;
  }

  final PurposeKind _kind;
  final String _glyph;
  final bool _zh;
  final AppLocalizations _l;
  final String _exampleName;
  final String _exampleItem;
  final String _exampleGlyph;
  final String _exampleIntro;
  final RecipeDailySource _exampleDaily;
  /// 还归我们管的几处，和上次填的内容
  final Map<_Slot, String> _filled = {};

  /// 计划换了一份之后调用。自己写的，想开始时说的话归我们管，跟着名字变；AI 起草的给了一句，当作用户自己写的
  void planReplaced(RecipeDraft draft, {required bool byAi}) {
    if (byAi) {
      _filled.remove(_Slot.start);
    } else {
      _filled[_Slot.start] = draft.plan!.start;
    }
    apply(draft);
  }

  /// 草稿改了之后调用
  void apply(RecipeDraft draft) {
    final values = _valuesOf(draft);
    for (final slot in _filled.keys.toList()) {
      // 在"更多设置"里去掉了计划，还可能放回同一份：先不管这一处，也不放手
      if (slot == _Slot.start && draft.plan == null) continue;
      if (_read(slot, draft) != _filled[slot]) {
        _filled.remove(slot);
      } else {
        _write(slot, draft, _filled[slot] = values[slot]!);
      }
    }
  }

  Map<_Slot, String> _valuesOf(RecipeDraft d) => {
        _Slot.glyph: _glyphOf(d.name.trim()),
        _Slot.intro: _introOf(d),
        if (_kind == PurposeKind.log) ...{
          _Slot.say: _sayOf(d),
          _Slot.ask: _askOf(d),
          _Slot.remind: _remindLine(d, _l),
        },
        if (d.plan != null) _Slot.start: _startLine(d, _l),
      };

  String _glyphOf(String name) {
    if (name == _exampleName && _exampleGlyph.isNotEmpty) return _exampleGlyph;
    final first = RegExp(_zh ? r'[\u4e00-\u9fff]' : r'[A-Za-z]').firstMatch(name)?.group(0);
    return first?.toUpperCase() ?? _glyph;
  }

  String _introOf(RecipeDraft d) {
    final item = _firstItem(d);
    // 内容还是例子原来的：用例子的简介。"每天给我一条"换了内容从哪来也算改过
    final asExample = _exampleIntro.isNotEmpty &&
        d.name.trim() == _exampleName &&
        item == _exampleItem &&
        (_kind != PurposeKind.daily || d.daily == _exampleDaily);
    return switch (_kind) {
      _ when asExample => _exampleIntro,
      PurposeKind.log => item.isEmpty ? _l.pluginBuilderAutoIntroLogEmpty : _l.pluginBuilderAutoIntroLog(item),
      PurposeKind.daily =>
        d.daily == RecipeDailySource.model ? _l.pluginBuilderAutoIntroDailyAi : _l.pluginBuilderAutoIntroDaily,
      PurposeKind.write => _l.pluginBuilderAutoIntroWrite,
      PurposeKind.inbox => _l.pluginBuilderAutoIntroInbox,
      PurposeKind.remind => _l.pluginBuilderAutoIntroRemind,
      PurposeKind.practice => d.plan == null ? '' : _planIntro(d.plan!),
    };
  }

  String _planIntro(PlanDraft plan) {
    final times = [for (final stage in plan.stages) stage.timesPerWeek]..sort();
    final range = times.first == times.last ? '${times.first}' : '${times.first}–${times.last}';
    return _l.pluginBuilderAutoIntroPlan(plan.totalWeeks, range);
  }

  static String _firstItem(RecipeDraft d) => d.fields.isEmpty ? '' : d.fields.first.label.trim();

  String _sayOf(RecipeDraft d) {
    final item = _firstItem(d);
    if (item.isEmpty) return '';
    final f = d.fields.first;
    return switch (f.type) {
      RecipeFieldType.number => _l.pluginBuilderAutoSayNumber(item, f.unit.trim()).trim(),
      RecipeFieldType.boolean => _l.pluginBuilderAutoSayBoolean(item),
      RecipeFieldType.choice when f.options.isNotEmpty => _l.pluginBuilderAutoSayChoice(item, f.options.first),
      _ => _l.pluginBuilderAutoSayText(item),
    };
  }

  String _askOf(RecipeDraft d) => d.name.trim().isEmpty ? '' : _l.pluginBuilderAutoAsk(d.name.trim());

  /// 这句话属于哪一项本事；在"更多设置"里删掉或换了做法就没有了，那句也不再归我们管
  static RecipeAbilityDraft? _abilityOf(_Slot slot, RecipeDraft d) {
    final action = slot == _Slot.say ? RecipeAction.addRecord : RecipeAction.showRecent;
    return d.abilities.where((a) => a.action == action).firstOrNull;
  }

  static String? _read(_Slot slot, RecipeDraft d) => switch (slot) {
        _Slot.glyph => d.glyph,
        _Slot.intro => d.intro,
        _Slot.say || _Slot.ask => _abilityOf(slot, d)?.example,
        _Slot.remind => d.remindText,
        _Slot.start => d.plan?.start,
      };

  static void _write(_Slot slot, RecipeDraft d, String value) {
    switch (slot) {
      case _Slot.glyph:
        d.glyph = value;
      case _Slot.intro:
        d.intro = value;
      case _Slot.say || _Slot.ask:
        _abilityOf(slot, d)!.example = value;
      case _Slot.remind:
        d.remindText = value;
      case _Slot.start:
        d.plan!.start = value;
    }
  }
}
