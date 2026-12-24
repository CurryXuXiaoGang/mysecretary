import '../models/plugin.dart';
import '../models/plugin_page.dart';

// ─── Enums ────────────────────────────────────────────────────────────────────

enum RecipeFieldType {
  text,
  number,
  boolean,
  choice;

  static RecipeFieldType fromString(String s) => switch (s) {
        'number'  => RecipeFieldType.number,
        'boolean' => RecipeFieldType.boolean,
        'choice'  => RecipeFieldType.choice,
        _         => RecipeFieldType.text,
      };

  String toJsonString() => switch (this) {
        RecipeFieldType.text    => 'text',
        RecipeFieldType.number  => 'number',
        RecipeFieldType.boolean => 'boolean',
        RecipeFieldType.choice  => 'choice',
      };
}

enum RecipeAction {
  addRecord,
  showRecent,
  askModel,
  suggestTasks;

  static RecipeAction fromString(String s) => switch (s) {
        'show_recent'   => RecipeAction.showRecent,
        'ask_model'     => RecipeAction.askModel,
        'suggest_tasks' => RecipeAction.suggestTasks,
        _               => RecipeAction.addRecord,
      };

  String toJsonString() => switch (this) {
        RecipeAction.addRecord    => 'add_record',
        RecipeAction.showRecent   => 'show_recent',
        RecipeAction.askModel     => 'ask_model',
        RecipeAction.suggestTasks => 'suggest_tasks',
      };
}

enum RecipeDailySource { none, pool, model, recordsSummary }
enum RecipePageShow { none, records, pool, text }

// ─── Draft 类 ─────────────────────────────────────────────────────────────────

class RecipeFieldDraft {
  String? key;
  String label;
  RecipeFieldType type;
  String unit;
  /// 数字怎么汇总：真是只看最近一次（体重这类），假是加起来
  bool latestOnly;
  List<String> options;

  RecipeFieldDraft({
    this.key,
    this.label = '',
    this.type = RecipeFieldType.text,
    this.unit = '',
    this.latestOnly = false,
    List<String>? options,
  }) : options = options ?? [];

  factory RecipeFieldDraft.fromJson(Map<String, dynamic> json) => RecipeFieldDraft(
        key:     json['key']     as String?,
        label:   json['label']   as String? ?? '',
        type:    RecipeFieldType.fromString(json['type'] as String? ?? 'text'),
        unit:    json['unit']    as String? ?? '',
        latestOnly: json['agg'] == 'latest',
        options: (json['options'] as List<dynamic>?)
                     ?.map((e) => e as String)
                     .toList() ??
                 [],
      );

  Map<String, dynamic> toJson() {
    final m = <String, dynamic>{
      if (key != null) 'key': key,
      'label': label,
      'type':  type.toJsonString(),
    };
    // 单位和汇总方式只属于数字字段、选项只属于选项字段：改过类型后留下的旧值不发（后端会把它当成不合格）
    if (type == RecipeFieldType.number) {
      if (unit.isNotEmpty) m['unit'] = unit;
      if (latestOnly) m['agg'] = 'latest';
    }
    if (type == RecipeFieldType.choice) m['options'] = options;
    return m;
  }
}

class RecipeAbilityDraft {
  RecipeAction action;
  String when;
  String example;
  String prompt;
  int recentDays;

  RecipeAbilityDraft({
    this.action = RecipeAction.addRecord,
    this.when = '',
    this.example = '',
    this.prompt = '',
    this.recentDays = 0,
  });

  factory RecipeAbilityDraft.fromJson(Map<String, dynamic> json) => RecipeAbilityDraft(
        action:     RecipeAction.fromString(json['action'] as String? ?? 'add_record'),
        when:       json['when']       as String? ?? '',
        example:    json['example']    as String? ?? '',
        prompt:     json['prompt']     as String? ?? '',
        recentDays: json['recentDays'] as int?    ?? 0,
      );

  Map<String, dynamic> toJson() {
    final m = <String, dynamic>{
      'action': action.toJsonString(),
      // 没有就不发，后端按例句生成
      if (when.isNotEmpty) 'when': when,
    };
    if (example.isNotEmpty)  m['example']    = example;
    if (prompt.isNotEmpty)   m['prompt']     = prompt;
    if (recentDays > 0)      m['recentDays'] = recentDays;
    return m;
  }
}

class RecipeDraft {
  String name;
  String glyph;
  String color;
  String intro;
  bool hasRecord;
  List<RecipeFieldDraft> fields;
  List<RecipeAbilityDraft> abilities;
  RecipeDailySource daily;
  List<String> pool;
  String poolOrder;    // 'sequential' | 'random'
  String dailyPrompt;
  RecipePageShow page;
  String pageText;

  RecipeDraft({
    this.name = '',
    this.glyph = '',
    this.color = '#7C3AED',
    this.intro = '',
    this.hasRecord = false,
    List<RecipeFieldDraft>? fields,
    List<RecipeAbilityDraft>? abilities,
    this.daily = RecipeDailySource.none,
    List<String>? pool,
    this.poolOrder = 'sequential',
    this.dailyPrompt = '',
    this.page = RecipePageShow.none,
    this.pageText = '',
  })  : fields    = fields    ?? [],
        abilities = abilities ?? [],
        pool      = pool      ?? [];

  /// 一份新的草稿，改它不影响这一份；只带会发给后端的内容
  RecipeDraft copy() => RecipeDraft.fromJson(toJson());

  factory RecipeDraft.fromJson(Map<String, dynamic> json) {
    final icon = json['icon'] as Map<String, dynamic>? ?? <String, dynamic>{};

    // Parse daily
    RecipeDailySource dailySource = RecipeDailySource.none;
    List<String> pool = [];
    String poolOrder = 'sequential';
    String dailyPrompt = '';
    final dailyJson = json['daily'] as Map<String, dynamic>?;
    if (dailyJson != null) {
      switch (dailyJson['source'] as String?) {
        case 'pool':
          dailySource = RecipeDailySource.pool;
          pool = (dailyJson['pool'] as List<dynamic>?)
                     ?.map((e) => e as String)
                     .toList() ??
               [];
          poolOrder = dailyJson['order'] as String? ?? 'sequential';
        case 'model':
          dailySource = RecipeDailySource.model;
          dailyPrompt = dailyJson['prompt'] as String? ?? '';
        case 'records_summary':
          dailySource = RecipeDailySource.recordsSummary;
      }
    }

    // Parse page
    RecipePageShow pageShow = RecipePageShow.none;
    String pageText = '';
    final pageJson = json['page'] as Map<String, dynamic>?;
    if (pageJson != null) {
      switch (pageJson['show'] as String?) {
        case 'records':
          pageShow = RecipePageShow.records;
        case 'pool':
          pageShow = RecipePageShow.pool;
        case 'text':
          pageShow = RecipePageShow.text;
          pageText = pageJson['text'] as String? ?? '';
      }
    }

    final recordJson = json['record'] as Map<String, dynamic>?;
    return RecipeDraft(
      name:       json['name']  as String? ?? '',
      glyph:      icon['glyph'] as String? ?? '',
      color:      icon['color'] as String? ?? '#7C3AED',
      intro:      json['intro'] as String? ?? '',
      hasRecord:  recordJson != null,
      fields: (recordJson?['fields'] as List<dynamic>?)
                  ?.map((e) => RecipeFieldDraft.fromJson(e as Map<String, dynamic>))
                  .toList() ??
              [],
      abilities: (json['abilities'] as List<dynamic>?)
                     ?.map((e) => RecipeAbilityDraft.fromJson(e as Map<String, dynamic>))
                     .toList() ??
                 [],
      daily:      dailySource,
      pool:       pool,
      poolOrder:  poolOrder,
      dailyPrompt: dailyPrompt,
      page:       pageShow,
      pageText:   pageText,
    );
  }

  Map<String, dynamic> toJson() {
    final m = <String, dynamic>{
      'name':  name,
      'icon':  {'glyph': glyph, 'color': color},
      'intro': intro,
    };

    if (hasRecord) {
      m['record'] = {'fields': fields.map((f) => f.toJson()).toList()};
    }

    m['abilities'] = abilities.map((a) => a.toJson()).toList();

    switch (daily) {
      case RecipeDailySource.pool:
        m['daily'] = {'source': 'pool', 'pool': pool, 'order': poolOrder};
      case RecipeDailySource.model:
        m['daily'] = {'source': 'model', 'prompt': dailyPrompt};
      case RecipeDailySource.recordsSummary:
        m['daily'] = {'source': 'records_summary'};
      case RecipeDailySource.none:
        break;
    }

    switch (page) {
      case RecipePageShow.records:
        m['page'] = {'show': 'records'};
      case RecipePageShow.pool:
        m['page'] = {'show': 'pool'};
      case RecipePageShow.text:
        m['page'] = {'show': 'text', 'text': pageText};
      case RecipePageShow.none:
        break;
    }

    return m;
  }
}

// ─── Info 和 Preview 模型 ─────────────────────────────────────────────────────

class RecipeTemplateInfo {
  final String id;
  final String title;
  final String description;
  final RecipeDraft draft;

  const RecipeTemplateInfo({
    required this.id,
    required this.title,
    required this.description,
    required this.draft,
  });

  factory RecipeTemplateInfo.fromJson(Map<String, dynamic> json) => RecipeTemplateInfo(
        id:          json['id']          as String,
        title:       json['title']       as String,
        description: json['description'] as String,
        draft:       RecipeDraft.fromJson(json['draft'] as Map<String, dynamic>),
      );
}

/// 用途：每一类有哪几步写在 App 里（builder_flow.dart），所以 App 认得的才显示
enum PurposeKind {
  log,
  daily,
  write,
  inbox;

  static PurposeKind? of(Object? id) => values.asNameMap()[id];
}

/// 一类用途里现成的例子
class ExampleInfo {
  final String id;
  final String label;
  final RecipeDraft draft;
  /// 试写时预填的内容，没有是空串
  final String sample;

  const ExampleInfo({required this.id, required this.label, required this.draft, this.sample = ''});

  factory ExampleInfo.fromJson(Map<String, dynamic> json) => ExampleInfo(
        id:     json['id']    as String,
        label:  json['label'] as String,
        draft:  RecipeDraft.fromJson(json['draft'] as Map<String, dynamic>),
        sample: json['sample'] as String? ?? '',
      );
}

class PurposeInfo {
  final PurposeKind kind;
  final String title;
  final String description;
  /// 名字里取不出字时图标上用的字
  final String glyph;
  final String color;
  final List<ExampleInfo> examples;

  const PurposeInfo({
    required this.kind,
    required this.title,
    required this.description,
    required this.glyph,
    required this.color,
    required this.examples,
  });

  /// App 不认识的用途返回 null
  static PurposeInfo? fromJson(Map<String, dynamic> json) {
    final kind = PurposeKind.of(json['id']);
    if (kind == null) return null;
    return PurposeInfo(
      kind:        kind,
      title:       json['title']       as String,
      description: json['description'] as String,
      glyph:       json['glyph']       as String,
      color:       json['color']       as String,
      examples: (json['examples'] as List<dynamic>)
          .map((e) => ExampleInfo.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}

class BuilderInfo {
  final bool canCreate;
  final List<PurposeInfo> purposes;
  final List<RecipeTemplateInfo> templates;
  final List<String> colors;
  final Map<String, int> limits;

  const BuilderInfo({
    required this.canCreate,
    this.purposes = const [],
    this.templates = const [],
    required this.colors,
    required this.limits,
  });

  /// 没有 purposes 的是旧后端，新流程走不通，按不能新建处理
  factory BuilderInfo.fromJson(Map<String, dynamic> json) => BuilderInfo(
        canCreate: json['canCreate'] as bool && json['purposes'] is List,
        purposes: (json['purposes'] as List<dynamic>? ?? [])
            .map((e) => PurposeInfo.fromJson(e as Map<String, dynamic>))
            .nonNulls
            .toList(),
        colors: (json['colors'] as List<dynamic>).map((e) => e as String).toList(),
        limits: (json['limits'] as Map<String, dynamic>).map((k, v) => MapEntry(k, (v as num).toInt())),
      );
}

class RecipeIssueInfo {
  final String path;
  final String reason;

  const RecipeIssueInfo({required this.path, required this.reason});

  factory RecipeIssueInfo.fromJson(Map<String, dynamic> json) => RecipeIssueInfo(
        path:   json['path']   as String,
        reason: json['reason'] as String,
      );
}

class RecipePreview {
  final PluginDetail detail;
  final PluginPageSpec page;
  final PluginChatCard? dailyCard;
  final List<String> examples;

  const RecipePreview({
    required this.detail,
    required this.page,
    required this.dailyCard,
    required this.examples,
  });

  factory RecipePreview.fromJson(Map<String, dynamic> json) => RecipePreview(
        detail:    PluginDetail.fromJson(json['detail'] as Map<String, dynamic>),
        page:      PluginPageSpec.fromJson(json['page'] as Map<String, dynamic>),
        dailyCard: json['dailyCard'] != null
                       ? PluginChatCard.fromJson(json['dailyCard'] as Map<String, dynamic>)
                       : null,
        examples: (json['examples'] as List<dynamic>).map((e) => e as String).toList(),
      );
}

// ─── 建好以后的样子 ───────────────────────────────────────────────────────────

/// 用户会遇到的场合，后端按顺序排好；App 不认识的跳过
sealed class RecipeScene {
  const RecipeScene();

  static List<RecipeScene> listFromJson(List<dynamic> json) =>
      json.map((e) => _fromJson(e as Map<String, dynamic>)).nonNulls.toList();

  static RecipeScene? _fromJson(Map<String, dynamic> json) {
    PluginChatCard card() => PluginChatCard.fromJson(json['card'] as Map<String, dynamic>);
    return switch (json['type']) {
      'chat' => ChatScene(
          say: json['say'] as String?,
          reply: json['reply'] as String,
          card: card(),
          ai: json['ai'] == true,
          alsoAsk: json['alsoAsk'] as String?,
        ),
      'daily' => DailyScene(card: card(), ai: json['ai'] == true),
      'page' => PageScene(
          blocks: (json['blocks'] as List<dynamic>).map((b) => PluginBlock.fromJson(b as Map<String, dynamic>)).toList(),
        ),
      'organize' => OrganizeScene(
          say: json['say'] as String?,
          list: json['list'] as String,
          agree: json['agree'] as String,
          done: json['done'] as String,
          card: json['card'] == null ? null : card(),
        ),
      _ => null,
    };
  }
}

/// 平时聊天：用户说一句，秘书回一句，下面一张卡片
final class ChatScene extends RecipeScene {
  /// 没写例句的旧插件是 null
  final String? say;
  final String reply;
  final PluginChatCard card;
  /// 卡片里的文字该由 AI 写，现在是占位文字
  final bool ai;
  final String? alsoAsk;
  const ChatScene({this.say, required this.reply, required this.card, this.ai = false, this.alsoAsk});
}

/// 每天第一次打开聊天
final class DailyScene extends RecipeScene {
  final PluginChatCard card;
  final bool ai;
  const DailyScene({required this.card, this.ai = false});
}

/// 点开插件看到的内容
final class PageScene extends RecipeScene {
  final List<PluginBlock> blocks;
  const PageScene({required this.blocks});
}

/// 整理成任务的一段对话：秘书列出来、用户同意、建好、从这里拿走
final class OrganizeScene extends RecipeScene {
  final String? say;
  final String list;
  final String agree;
  final String done;
  final PluginChatCard? card;
  const OrganizeScene({this.say, required this.list, required this.agree, required this.done, this.card});
}
