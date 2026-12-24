import 'package:flutter/foundation.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../services/api_error.dart';
import '../../../../services/api_service.dart';
import 'builder_flow.dart';

/// 一个例子改到什么样了
class _Work {
  _Work(PurposeInfo purpose, String language, ExampleInfo example)
      : exampleId = example.id,
        material = example.sample,
        draft = example.draft.copy(),
        autoFill = AutoFill(purpose, language, example.draft) {
    autoFill.apply(draft);
  }

  final String exampleId;
  final RecipeDraft draft;
  final AutoFill autoFill;
  /// 试写时给它的内容
  String material;
  /// 最近一次试写的结果，和当时的要求：要求改了，旧结果就不再用
  ({String prompt, String text})? tried;
}

/// 新建、编辑一个插件时的状态。界面只读它、调它的方法；每类有哪几步、查什么在 builder_flow.dart
class BuilderController extends ChangeNotifier {
  BuilderController(this.info, this.language);

  final BuilderInfo info;
  /// 插件的语言：新建时是界面语言
  final String language;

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

  bool _trying = false;
  String? _tryError;

  PurposeInfo? get purpose => _purpose;
  RecipeDraft get draft => _work!.draft;
  List<ExampleInfo> get examples => _purpose!.examples;
  String get exampleId => _work!.exampleId;
  /// 后端按现在的草稿画出来的样子，进到要画样子的那一步时取；没取到是 null
  List<RecipeScene>? get scenes => _scenes;
  /// null 是第一步"选用途"
  BuilderStep? get step => _step;

  /// 现在的内容还能用这一类的几步改；混着搭过的只能用"更多设置"改
  bool get _fits => _purpose != null && purposeOf(draft) == _purpose!.kind;
  List<BuilderStep> get _steps => _fits ? stepsOf(_purpose!.kind) : const [BuilderStep.more, BuilderStep.result];

  /// 第几步、一共几步；第一步、"更多设置"和混着搭过的没有
  (int, int)? get progress {
    if (_step == null || _step == BuilderStep.more || !_fits) return null;
    return (_steps.indexOf(_step!) + 2, _steps.length + 1);
  }

  /// 在开头那一步，再返回就离开这一页
  bool get atEntry => _step == null;

  List<StepIssue> get issues => _step == null ? const [] : issuesOf(_step!, draft, info.limits, language);

  StepIssue? issueAt(String path) => issues.where((i) => i.path == path).firstOrNull;

  void _go(BuilderStep? step, {bool detour = false}) {
    _step = step;
    _detour = detour;
    _tryError = null;
    _scenes = null;
    _ticket++;
    if (step == BuilderStep.logDaily) _loadScenes();
    notifyListeners();
  }

  Future<void> _loadScenes() async {
    final ticket = _ticket;
    // "每天要不要看一眼"画的是打开之后的样子
    final draft = this.draft.copy()..daily = RecipeDailySource.recordsSummary;
    try {
      final scenes = await ApiService().previewScenes(draft.toJson());
      if (_disposed || ticket != _ticket) return;
      _scenes = scenes;
      notifyListeners();
    } catch (_) {
      // 这一步取不到就不画，不影响往下走
    }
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
  String? get tried => _work!.tried?.prompt == _request ? _work!.tried?.text : null;
  String? get tryError => _tryError;
  bool get trying => _trying;
  bool get canTry =>
      !_trying && _request.isNotEmpty && _request.length <= (info.limits['prompt'] ?? _request.length);

  Future<void> tryWrite() async {
    final work = _work!;
    final prompt = _request;
    _trying = true;
    _tryError = null;
    notifyListeners();
    try {
      final daily = draft.daily == RecipeDailySource.model;
      final text = await ApiService().tryRecipe(daily: daily, prompt: prompt, material: work.material.trim());
      work.tried = (prompt: prompt, text: text);
    } catch (e) {
      _tryError = errorMessageOf(e);
    }
    _trying = false;
    if (!_disposed) notifyListeners();
  }

  bool _disposed = false;

  @override
  void dispose() {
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
    if (_detour) return _go(BuilderStep.result);
    final i = _steps.indexOf(_step!);
    _go(i > 0 ? _steps[i - 1] : null);
  }

  void openMore() => _go(BuilderStep.more, detour: true);

  /// 改草稿都走这里：改完把还归我们管的几处代填一遍
  void edit(void Function(RecipeDraft draft) change) {
    change(draft);
    _work!.autoFill.apply(draft);
    notifyListeners();
  }
}
