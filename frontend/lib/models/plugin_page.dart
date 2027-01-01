/// 动作：id 以 app: 开头的由 App 本地处理，不发给服务端
class PluginAction {
  final String id;
  final Map<String, dynamic>? payload;

  const PluginAction({required this.id, this.payload});

  bool get isAppAction => id.startsWith('app:');

  factory PluginAction.fromJson(Map<String, dynamic> json) => PluginAction(
        id: json['id'] as String? ?? '',
        payload: json['payload'] as Map<String, dynamic>?,
      );
}

/// 外部链接
class PluginLink {
  final String url;
  final String? label;

  const PluginLink({required this.url, this.label});

  factory PluginLink.fromJson(Map<String, dynamic> json) => PluginLink(
        url: json['url'] as String,
        label: json['label'] as String?,
      );
}

/// 卡片列表里的单张卡片
class PluginCard {
  final String? title, body, meta;
  final List<String> tags;
  final PluginLink? link;
  final PluginAction? action;
  /// 正文先收成两行，点一下展开
  final bool clamp;
  /// false：没有要复制的东西
  final bool copyable;

  /// 专供复制的全文，不显示在卡片上
  final String? copyText;

  const PluginCard({
    this.title,
    this.body,
    this.meta,
    this.tags = const [],
    this.link,
    this.action,
    this.clamp = false,
    this.copyable = true,
    this.copyText,
  });

  factory PluginCard.fromJson(Map<String, dynamic> json) => PluginCard(
        title: json['title'] as String?,
        body: json['body'] as String?,
        meta: json['meta'] as String?,
        tags: (json['tags'] as List<dynamic>? ?? []).map((e) => e as String).toList(),
        link: json['link'] != null ? PluginLink.fromJson(json['link'] as Map<String, dynamic>) : null,
        action: json['action'] != null ? PluginAction.fromJson(json['action'] as Map<String, dynamic>) : null,
        clamp: json['clamp'] == true,
        copyable: json['copyable'] != false,
        copyText: json['copy_text'] as String?,
      );

  /// 长按复制时放进剪贴板的内容：有全文就用全文，否则标题、正文、链接网址各占一行
  String get copyContent {
    final full = copyText;
    if (full != null && full.isNotEmpty) return full;
    return [title, body, link?.url].whereType<String>().where((s) => s.isNotEmpty).join('\n');
  }
}

/// 按钮行里的单个按钮
class PluginButton {
  final String label;
  final bool primary; // style=='primary' → true，'secondary' → false
  final PluginAction action;

  const PluginButton({required this.label, required this.primary, required this.action});

  factory PluginButton.fromJson(Map<String, dynamic> json) => PluginButton(
        label: json['label'] as String,
        primary: (json['style'] as String?) == 'primary',
        action: PluginAction.fromJson(json['action'] as Map<String, dynamic>),
      );
}

/// 积木：密封类，共九种子类，另有 UnsupportedBlock 兜底
sealed class PluginBlock {
  const PluginBlock();

  static PluginBlock fromJson(Map<String, dynamic> json) {
    final type = json['type'] as String? ?? '';
    return switch (type) {
      'section' => SectionBlock(title: json['title'] as String? ?? ''),
      'text' => TextBlock(text: json['text'] as String? ?? '', copyable: json['copyable'] == true),
      'card_list' => CardListBlock(
          items: (json['items'] as List<dynamic>? ?? [])
              .map((e) => PluginCard.fromJson(e as Map<String, dynamic>))
              .toList()),
      'buttons' => ButtonsBlock(
          buttons: (json['buttons'] as List<dynamic>? ?? [])
              .map((e) => PluginButton.fromJson(e as Map<String, dynamic>))
              .toList()),
      'search' => SearchBlock(
          placeholder: json['placeholder'] as String? ?? '',
          value: json['value'] as String?,
          action: PluginAction.fromJson(json['action'] as Map<String, dynamic>? ?? {})),
      'input' => InputBlock(
          placeholder: json['placeholder'] as String? ?? '',
          multiline: json['multiline'] as bool? ?? false,
          submitLabel: json['submitLabel'] as String? ?? '',
          action: PluginAction.fromJson(json['action'] as Map<String, dynamic>? ?? {})),
      'empty' => EmptyBlock(
          title: json['title'] as String? ?? '',
          body: json['body'] as String?),
      'notice' => NoticeBlock(
          warning: (json['tone'] as String?) == 'warning',
          text: json['text'] as String? ?? ''),
      'chart' => ChartBlock.tryParse(json) ?? UnsupportedBlock(type: type),
      _ => UnsupportedBlock(type: type),
    };
  }
}

final class SectionBlock extends PluginBlock {
  final String title;
  const SectionBlock({required this.title});
}

final class TextBlock extends PluginBlock {
  final String text;
  /// 下面显示"复制"（AI 写好的内容）
  final bool copyable;
  const TextBlock({required this.text, this.copyable = false});
}

final class CardListBlock extends PluginBlock {
  final List<PluginCard> items;
  const CardListBlock({required this.items});
}

final class ButtonsBlock extends PluginBlock {
  final List<PluginButton> buttons;
  const ButtonsBlock({required this.buttons});
}

final class SearchBlock extends PluginBlock {
  final String placeholder;
  final String? value;
  final PluginAction action;
  const SearchBlock({required this.placeholder, this.value, required this.action});
}

final class InputBlock extends PluginBlock {
  final String placeholder;
  final bool multiline;
  final String submitLabel;
  final PluginAction action;
  const InputBlock({
    required this.placeholder,
    required this.multiline,
    required this.submitLabel,
    required this.action,
  });
}

final class EmptyBlock extends PluginBlock {
  final String title;
  final String? body;
  const EmptyBlock({required this.title, this.body});
}

final class NoticeBlock extends PluginBlock {
  final bool warning; // true=warning，false=info
  final String text;
  const NoticeBlock({required this.warning, required this.text});
}

enum ChartKind { line, bar, month }

/// 图。大字、说明、刻度和每天的数都是服务端算好的，App 只负责画
final class ChartBlock extends PluginBlock {
  final ChartKind kind;

  /// 有几张图时写明是哪一项
  final String? title;

  /// 图上面的大字，和后面的小字
  final String value;
  final String? suffix;

  /// 每天那个数的单位，点到某一天时写在数后面
  final String? unit;
  final String? note;

  /// 从哪天画到哪天，都含
  final DateTime from, to;
  final List<double> ticks;

  /// 有数的日子；格子里 1 是做了，0 是没做
  final Map<DateTime, double> points;

  const ChartBlock({
    required this.kind,
    this.title,
    required this.value,
    this.suffix,
    this.unit,
    this.note,
    required this.from,
    required this.to,
    this.ticks = const [],
    required this.points,
  });

  /// 读不出来的返回 null：不认识的画法，或者少了哪一项、写法变了。
  /// 图存在聊天记录里，抛错会让整段记录都打不开；以后服务端改了，旧版 App 只是少一张图
  static ChartBlock? tryParse(Map<String, dynamic> json) {
    final kind = ChartKind.values.asNameMap()[json['kind']];
    if (kind == null) return null;
    try {
      final ticks = [for (final t in json['ticks'] as List<dynamic>? ?? []) (t as num).toDouble()];
      if (kind != ChartKind.month && ticks.length < 2) return null;
      return ChartBlock(
        kind: kind,
        title: json['title'] as String?,
        value: json['value'] as String,
        suffix: json['suffix'] as String?,
        unit: json['unit'] as String?,
        note: json['note'] as String?,
        from: _day(json['from']),
        to: _day(json['to']),
        ticks: ticks,
        points: {
          for (final p in (json['points'] as List<dynamic>).cast<Map<String, dynamic>>())
            _day(p['day']): (p['value'] as num).toDouble(),
        },
      );
    } catch (_) {
      return null;
    }
  }

  /// 只有日期，按世界标准时间存：换算天数时不受夏令时影响
  static DateTime _day(Object? text) => DateTime.parse('${text}T00:00:00Z');

  int get days => to.difference(from).inDays + 1;

  DateTime dayAt(int index) => from.add(Duration(days: index));

  /// 长按复制：图上面的文字，各占一行
  String get copyText =>
      [title, suffix == null ? value : '$value $suffix', note].whereType<String>().join('\n');
}

/// 未知积木类型：不显示，不报错
final class UnsupportedBlock extends PluginBlock {
  final String type;
  const UnsupportedBlock({required this.type});
}

/// 整页说明书
class PluginPageSpec {
  final String title;
  final List<PluginBlock> blocks;

  const PluginPageSpec({required this.title, required this.blocks});

  /// 在问用户一件事，比如要不要删这条记录
  bool get asks => Iterable<int>.generate(blocks.length).any((i) => isQuestion(blocks, i));

  /// 第 i 块是不是一问的开头：提示条，紧跟着让用户选的按钮
  static bool isQuestion(List<PluginBlock> blocks, int i) =>
      blocks[i] is NoticeBlock && i + 1 < blocks.length && blocks[i + 1] is ButtonsBlock;

  factory PluginPageSpec.fromJson(Map<String, dynamic> json) => PluginPageSpec(
        title: json['title'] as String? ?? '',
        blocks: (json['blocks'] as List<dynamic>? ?? [])
            .map((b) => PluginBlock.fromJson(b as Map<String, dynamic>))
            .toList(),
      );
}

/// 聊天卡片：只含 text、card_list、notice、chart（由渲染层过滤）
class PluginChatCard {
  final String? title;
  final List<PluginBlock> blocks;

  const PluginChatCard({this.title, required this.blocks});

  factory PluginChatCard.fromJson(Map<String, dynamic> json) => PluginChatCard(
        title: json['title'] as String?,
        blocks: (json['blocks'] as List<dynamic>? ?? [])
            .map((b) => PluginBlock.fromJson(b as Map<String, dynamic>))
            .toList(),
      );
}

/// 助手消息上一张卡片的完整记录，带来源插件信息
class PluginCardRecord {
  final String pluginId;
  final String pluginName;
  final PluginChatCard card;

  const PluginCardRecord({required this.pluginId, required this.pluginName, required this.card});

  factory PluginCardRecord.fromJson(Map<String, dynamic> json) => PluginCardRecord(
        pluginId: json['pluginId'] as String,
        pluginName: json['pluginName'] as String,
        card: PluginChatCard.fromJson(json['card'] as Map<String, dynamic>),
      );
}

/// 插件动作结果：新页面（可选）+ 底部提示（可选）
class PluginActionResult {
  final PluginPageSpec? page;
  final String? toast;

  const PluginActionResult({this.page, this.toast});

  factory PluginActionResult.fromJson(Map<String, dynamic> json) => PluginActionResult(
        page: json['page'] != null
            ? PluginPageSpec.fromJson(json['page'] as Map<String, dynamic>)
            : null,
        toast: json['toast'] as String?,
      );
}
