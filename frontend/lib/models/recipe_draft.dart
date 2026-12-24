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
  List<String> options;

  RecipeFieldDraft({
    this.key,
    this.label = '',
    this.type = RecipeFieldType.text,
    this.unit = '',
    List<String>? options,
  }) : options = options ?? [];

  factory RecipeFieldDraft.fromJson(Map<String, dynamic> json) => RecipeFieldDraft(
        key:     json['key']     as String?,
        label:   json['label']   as String? ?? '',
        type:    RecipeFieldType.fromString(json['type'] as String? ?? 'text'),
        unit:    json['unit']    as String? ?? '',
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
    // 单位只属于数字字段、选项只属于选项字段：改过类型后留下的旧值不发（后端会把它当成不合格）
    if (type == RecipeFieldType.number && unit.isNotEmpty) m['unit'] = unit;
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
      'when':   when,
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

class BuilderInfo {
  final bool canCreate;
  final List<RecipeTemplateInfo> templates;
  final List<String> colors;
  final Map<String, int> limits;

  const BuilderInfo({
    required this.canCreate,
    required this.templates,
    required this.colors,
    required this.limits,
  });

  factory BuilderInfo.fromJson(Map<String, dynamic> json) => BuilderInfo(
        canCreate: json['canCreate'] as bool,
        templates: (json['templates'] as List<dynamic>)
                       .map((e) => RecipeTemplateInfo.fromJson(e as Map<String, dynamic>))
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
