import 'package:dio/dio.dart' show CancelToken;
import 'package:flutter/foundation.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../models/recipe_plan_draft.dart';
import '../../../../services/analytics/usage.dart';
import '../../../../services/analytics/usage_events.dart';
import '../../../../services/api_error.dart';
import '../../../../services/api_service.dart';
import 'builder_flow.dart';

/// 一个例子（或正在编辑的插件）改到什么样了
class _Work {
  _Work(PurposeInfo purpose, String language, ExampleInfo example)
      : exampleId = example.id,
        material = example.sample,
        draft = example.start(),
        autoFill = AutoFill(purpose, language, example.start()) {
    autoFill!.apply(draft);
  }

  _Work.edit(this.draft, String language)
      : exampleId = '',
        material = '',
        autoFill = AutoFill.editing(draft, language) {
    for (final a in draft.abilities) {
      _saved[a] = (action: a.action, example: a.example, when: a.when, recentDays: a.recentDays);
    }
  }

  final String exampleId;
  final RecipeDraft draft;
  /// 编辑时，以前写好的都算用户自己写的，不替他改；只有正好按计划写的简介例外，没有这样的就是 null
  final AutoFill? autoFill;
  /// 编辑前的每项本事，换了做法、改了说法又改回来时用
  final Map<RecipeAbilityDraft, ({RecipeAction action, String example, String when, int recentDays})> _saved = {};
  /// 试写时给它的内容；按周练习是"想练什么"的那段话
  String material;
  /// 最近一次试写：当时的要求、给它的内容，和写出来的。要求改了，旧结果就不再用
  ({String prompt, String material, String text})? tried;
  /// 正在试写；上一次没写出来的原因，和当时的要求：要求改了就不再显示
  bool trying = false;
  ({String prompt, String reason})? tryError;
  /// 正在起草的那个请求，走开时断开它；上一次没起草出来的原因，和那时候的那段话：之后又改了就不再显示
  CancelToken? drafting;
  ({String wish, String reason})? draftError;
  /// AI 起草回来的那一份计划
  PlanDraft? drafted;
}

/// 新建、编辑一个插件时的状态。界面只读它、调它的方法；每类有哪几步、查什么在 builder_flow.dart
class BuilderController extends ChangeNotifier {
  BuilderController(this.info, this.language)
      : pluginId = null,
        hadPlan = false,
        recorded = const [];

  /// 编辑：认得出是哪类用途就从那一类的第 2 步开始，认不出直接打开"更多设置"
  BuilderController.edit(this.info, this.language, String id, RecipeDraft draft, {required bool hasRecords})
      : pluginId = id,
        hadPlan = draft.plan != null,
        recorded = hasRecords ? draft.copy().fields : const [] {
    final kind = purposeOf(draft);
    _purpose = info.purposes.where((p) => p.kind == kind).firstOrNull;
    _work = _Work.edit(draft, language);
    _step = _steps.first;
  }

  final BuilderInfo info;
  /// 插件的语言：新建时是界面语言，编辑时是插件自己的
  final String language;
  /// 编辑的是哪个插件；新建是 null
  final String? pluginId;
  /// 编辑前就有练习计划：可能已经排过练习，要写明排好的不变
  final bool hadPlan;
  /// 已经有记录的插件，编辑前要记的几项：不能删、不能改类型，选项只能加
  final List<RecipeFieldDraft> recorded;

  PurposeInfo? _purpose;
  _Work? _work;
  /// 这一类用途里各个例子改到什么样，来回切换都留着
  final Map<String, _Work> _works = {};
  BuilderStep? _step;
  /// 从最后一步点进"更多设置"：返回时回最后一步
  bool _detour = false;

  List<RecipeScene>? _scenes;
  /// 每取一次样子加一，离开那一步也加一：晚到的结果对不上就不用
  int _ticket = 0;

  bool _saving = false;
  List<RecipeIssueInfo> _rejected = const [];
  String? _failure;

  /// 新建，还没选过用途：什么都没填
  bool get untouched => pluginId == null && _purpose == null;
  PurposeInfo? get purpose => _purpose;
  RecipeDraft get draft => _work!.draft;
  /// 现成的例子，编辑时没有
  List<ExampleInfo> get examples => pluginId == null ? _purpose!.examples : const [];
  String get exampleId => _work!.exampleId;
  /// 后端按现在的草稿画出来的样子，进到要画样子的那一步时取；没取到是 null
  List<RecipeScene>? get scenes => _scenes;
  /// 最后一步，后端说不合格的几处
  List<RecipeIssueInfo> get rejected => _rejected;
  /// 最后一步，连不上这类说不清是哪一处的原因
  String? get failure => _failure;
  bool get saving => _saving;
  bool get canSave => _scenes != null && !_saving;
  /// null 是第一步"选用途"
  BuilderStep? get step => _step;

  /// 现在的内容还能用这一类的几步改；混着搭过的只能用"更多设置"改。
  /// 新建按周练习时，写好计划之前什么都没有，也算；编辑时去掉了计划的不算
  bool get _fits {
    final kind = _purpose?.kind;
    if (kind == null) return false;
    return purposeOf(draft) == kind || (kind == PurposeKind.practice && pluginId == null && isBlank(draft));
  }

  List<BuilderStep> get _steps =>
      _fits ? stepsOf(_purpose!.kind).where(_reachable).toList() : const [BuilderStep.more, BuilderStep.result];

  /// 编辑时不再起草，没有"想练什么"；没有计划时，没有改计划那一步
  bool _reachable(BuilderStep step) => switch (step) {
        BuilderStep.planWish => pluginId == null,
        BuilderStep.planStages => draft.plan != null,
        _ => true,
      };

  /// 第几步、一共几步；第一步、"更多设置"和混着搭过的没有
  (int, int)? get progress {
    if (_step == null || _step == BuilderStep.more || !_fits) return null;
    final all = stepsOf(_purpose!.kind);
    return (all.indexOf(_step!) + 2, all.length + 1);
  }

  /// 在开头那一步，再返回就离开这一页：新建是第一步，编辑是打开时的那一步
  bool get atEntry => pluginId == null ? _step == null : !_detour && _step == _steps.first;

  List<StepIssue> get issues =>
      _step == null ? const [] : issuesOf(_step!, draft, info.limits, language, recorded: recorded);

  /// 这一项已经有记录
  bool isRecorded(RecipeFieldDraft field) => field.key != null && recorded.any((f) => f.key == field.key);

  StepIssue? issueAt(String path) => issues.where((i) => i.path == path).firstOrNull;

  void _go(BuilderStep? step, {bool detour = false}) {
    cancelDraft();
    _step = step;
    _detour = detour;
    recordStep();
    _reset();
    if (step == BuilderStep.logDaily || step == BuilderStep.result) _loadScenes();
    notifyListeners();
  }

  /// 新建时每到一步记一次；编辑不算，免得混进新建流程的漏斗里
  void recordStep() {
    if (pluginId != null) return;
    final step = _step;
    Usage.record(UsageEvent.pluginBuilderStep, {
      'step': step?.name ?? 'purpose',
      if (step != null) 'purpose': _purpose?.kind.name,
    });
  }

  void _reset() {
    _scenes = null;
    _rejected = const [];
    _failure = null;
    _ticket++;
  }

  /// 发给后端的插件包，带上插件自己的语言：界面是别的语言时，检查还按插件的来
  Map<String, dynamic> _packageOf(RecipeDraft d) => {'language': language, ...d.toJson()};

  Future<void> _loadScenes() async {
    final ticket = _ticket;
    // "每天要不要看一眼"画的是打开之后的样子；那一步取不到就不画，不影响往下走。提醒不画在这里，没填完的也不带
    final glance = _step == BuilderStep.logDaily;
    final json = _packageOf(glance
        ? (draft.copy()
          ..daily = RecipeDailySource.recordsSummary
          ..remindOn = false)
        : draft);
    List<RecipeScene>? scenes;
    Object? error;
    try {
      scenes = await ApiService().previewScenes(json);
    } catch (e) {
      error = e;
    }
    if (_disposed || ticket != _ticket) return;
    _scenes = scenes;
    if (error != null && !glance) _explain(error);
    notifyListeners();
  }

  void _explain(Object error) {
    if (error is RecipeInvalidException) {
      _rejected = error.issues;
    } else {
      _failure = errorMessageOf(error);
    }
  }

  void reload() {
    _reset();
    _loadScenes();
    notifyListeners();
  }

  /// 这一处该回哪一步改，那一步现在走不到就去"更多设置"；没有地方可改是 null
  BuilderStep? stepFor(String path) {
    final step = stepForPath(_fits ? _purpose!.kind : null, path);
    return step == null || _reachable(step) ? step : BuilderStep.more;
  }

  void fix(String path) {
    final step = stepFor(path)!;
    _go(step, detour: step == BuilderStep.more);
  }

  /// 保存，成功返回插件编号（之后一直算正在保存，等页面离开，免得再点一次又建一个）；
  /// 不成功返回 null，原因在 rejected 或 failure 里
  Future<String?> save() async {
    _saving = true;
    _rejected = const [];
    _failure = null;
    notifyListeners();
    try {
      final id = pluginId;
      if (id == null) return await ApiService().createRecipe(_packageOf(draft));
      await ApiService().updateRecipe(id, _packageOf(draft));
      return id;
    } catch (e) {
      _explain(e);
    }
    _saving = false;
    if (!_disposed) notifyListeners();
    return null;
  }

  // ─── 试写 ───

  /// 写给 AI 的要求：每天现写的那张，或者"帮我写东西"的那项
  String get _request => (draft.daily == RecipeDailySource.model
          ? draft.dailyPrompt
          : draft.abilities.where((a) => a.action == RecipeAction.askModel).firstOrNull?.prompt ?? '')
      .trim();

  String get material => _work!.material;
  set material(String value) => _work!.material = value;

  /// 试写的结果；没试过、试过之后又改了要求是 null
  String? get tried => triedFor(_request)?.text;
  ({String prompt, String material, String text})? triedFor(String request) =>
      _work!.tried?.prompt == request.trim() ? _work!.tried : null;
  String? get tryError => _work!.tryError?.prompt == _request ? _work!.tryError?.reason : null;
  bool get trying => _work!.trying;
  bool get canTry =>
      !trying && _request.isNotEmpty && _request.length <= (info.limits['prompt'] ?? _request.length);

  /// 写的时候可以去看别的例子，结果和没写出来的原因都记在点的那个例子上
  Future<void> tryWrite() async {
    if (!canTry) return;
    final work = _work!;
    final prompt = _request;
    final material = work.material.trim();
    work
      ..trying = true
      ..tryError = null;
    notifyListeners();
    try {
      final daily = draft.daily == RecipeDailySource.model;
      final text = await ApiService().tryRecipe(daily: daily, prompt: prompt, material: material, language: language);
      work.tried = (prompt: prompt, material: material, text: text);
    } catch (e) {
      work.tryError = (prompt: prompt, reason: errorMessageOf(e));
    }
    work.trying = false;
    if (!_disposed) notifyListeners();
  }

  // ─── 按周练习：想练什么、起草 ───

  /// 想练什么的那段话，只用来起草，不跟着插件存
  String get wish => material;
  set wish(String value) {
    material = value;
    notifyListeners(); // 空着、太长时不能起草，打字时按钮要跟着变
  }

  /// 现在这份计划是 AI 起草的
  bool get planByAi => draft.plan != null && identical(draft.plan, _work!.drafted);
  bool get drafting => _work!.drafting != null;
  /// 没起草出来的原因；没试过、之后又改了那段话是 null
  String? get draftError => _work!.draftError?.wish == wish.trim() ? _work!.draftError?.reason : null;
  bool get canDraft {
    final length = wish.trim().length;
    return !drafting && length > 0 && length <= (info.limits['planWish'] ?? length);
  }

  /// 让 AI 起草。写好就把名字、说法和每一段整个换掉，进第 3 步；没写出来时原来那份不动。
  /// 和试写一样，结果和没写出来的原因都记在点的那个例子上；这时已经在看别的例子就不换步
  Future<void> draftPlan() async {
    if (!canDraft) return;
    final work = _work!;
    final wish = this.wish.trim();
    final request = CancelToken();
    work
      ..drafting = request
      ..draftError = null;
    notifyListeners();
    ({String name, PlanDraft plan})? written;
    String? reason;
    try {
      written = await ApiService().draftPlan(wish, language, request);
    } catch (e) {
      reason = errorMessageOf(e);
    }
    if (request.isCancelled) return; // 走开了：晚到的不用，也不算没起草出来
    work.drafting = null;
    if (written == null) {
      // 等的时候可能又改了那段话：记现在的，之后再改才不显示原因
      work.draftError = (wish: work.material.trim(), reason: reason!);
    } else {
      work.draft
        ..name = written.name
        ..plan = work.drafted = written.plan;
      work.autoFill?.planReplaced(work.draft, byAi: true);
      if (work == _work) return _go(BuilderStep.planStages);
    }
    notifyListeners();
  }

  /// 断开正在起草的，服务端就停下、不扣点。换步和离开页面时自己会断开。
  /// 不通知界面：离开页面时界面正在拆，这时不能重画
  void cancelDraft() {
    for (final work in _works.values) {
      work.drafting?.cancel();
      work.drafting = null;
    }
  }

  /// 自己写：放一段空的，进第 3 步一项一项填。只在还没有计划时用
  void writeOwnPlan() {
    addPlan(draft, language);
    _work!
      ..draftError = null
      ..autoFill?.planReplaced(draft, byAi: false);
    _go(BuilderStep.planStages);
  }

  bool _disposed = false;

  @override
  void dispose() {
    cancelDraft();
    _disposed = true;
    super.dispose();
  }

  /// 选用途：再选同一类保留填过的，选另一类从头开始
  void choose(PurposeInfo purpose) {
    if (_purpose?.kind != purpose.kind) {
      _purpose = purpose;
      _works.clear();
      _open(purpose.examples.first);
    }
    _go(_steps.first);
  }

  void _open(ExampleInfo example) =>
      _work = _works.putIfAbsent(example.id, () => _Work(_purpose!, language, example));

  void chooseExample(String id) {
    _open(examples.firstWhere((e) => e.id == id));
    notifyListeners();
  }

  void next() => _go(_step == BuilderStep.more ? BuilderStep.result : _steps[_steps.indexOf(_step!) + 1]);

  void back() {
    if (_saving) return;
    final i = _steps.indexOf(_step!);
    // i 小于 0：在"更多设置"里混着搭过、又改回来，这一类的几步里没有"更多设置"。也回最后一步
    if (_detour || i < 0) return _go(BuilderStep.result);
    _go(i > 0 ? _steps[i - 1] : null);
  }

  void openMore() => _go(BuilderStep.more, detour: true);

  /// 改第 index 项"你会怎么跟秘书说"。换了说法，"秘书什么时候用"由后端按新的这句重新写；改回原来的，原来写的也回来
  void say(int index, String text) => edit((d) => _restoreWhen(d.abilities[index]..example = text));

  /// 换第 index 项的做法。整理成任务默认带上还存着的内容，不然整理不出什么；换回编辑前的做法，原来的设置也回来
  void does(int index, RecipeAction action) => edit((d) {
        final a = d.abilities[index]..action = action;
        final saved = _work!._saved[a];
        a.recentDays = saved?.action == action
            ? saved!.recentDays
            : action == RecipeAction.suggestTasks ? info.limits['recentDays'] ?? 31 : 0;
        _restoreWhen(a);
      });

  void _restoreWhen(RecipeAbilityDraft a) {
    final saved = _work!._saved[a];
    a.when = saved != null && saved.action == a.action && saved.example.trim() == a.example.trim() ? saved.when : '';
  }

  /// 改草稿都走这里：改完把还归我们管的几处代填一遍
  void edit(void Function(RecipeDraft draft) change) {
    change(draft);
    _work!.autoFill?.apply(draft);
    notifyListeners();
  }
}
