import 'package:flutter/material.dart' show Color;
import 'plugin_market.dart';

/// 插件与第三方账号的连接状态（由服务端 'none'|'connected'|'needs_reauth' 解析）
enum PluginConnection {
  none,
  connected,
  needsReauth;

  static PluginConnection fromString(String? s) => switch (s) {
        'connected' => PluginConnection.connected,
        'needs_reauth' => PluginConnection.needsReauth,
        _ => PluginConnection.none,
      };
}

// 插件图标：一个字形 + 一个 #RRGGBB 颜色
class PluginIcon {
  final String glyph;
  final String color;

  const PluginIcon({required this.glyph, required this.color});

  /// 把 #RRGGBB 解析成 Flutter Color
  Color get colorValue {
    final hex = color.replaceFirst('#', '');
    return Color(int.parse('FF$hex', radix: 16));
  }

  factory PluginIcon.fromJson(Map<String, dynamic> json) => PluginIcon(
        glyph: json['glyph'] as String,
        color: json['color'] as String,
      );
}

/// 插件设的到点提醒；[schedule] 是服务端写好的"工作日 10:00、15:00"
class PluginReminder {
  final List<String> times; // HH:MM
  final List<int> days; // 1 是周一，7 是周日
  final String text, schedule;

  const PluginReminder({required this.times, required this.days, required this.text, required this.schedule});

  bool get everyDay => days.length == 7;

  static PluginReminder? fromJson(Map<String, dynamic>? json) => json == null
      ? null
      : PluginReminder(
          times: (json['times'] as List<dynamic>).cast<String>(),
          days: (json['days'] as List<dynamic>).cast<int>(),
          text: json['text'] as String,
          schedule: json['schedule'] as String,
        );
}

/// 目录里的一行摘要
class PluginSummary {
  final String id, name, intro;
  final PluginIcon icon;
  final bool needsAccount, hasDailyCard, installed;
  final String? serviceName;
  final PluginConnection? connection;
  final String kind;
  final bool mine;
  final bool needsFix;
  /// 能照着排进日程的练习计划：官方方案、有计划的自建插件
  final bool hasPlan;
  final PluginReminder? reminder;

  /// 市场插件的作者名；非市场插件（编号不以 m- 开头）时为 null
  final String? authorName;

  /// 移出名单了，只能断开、卸载、删除
  final bool unavailable;

  const PluginSummary({
    required this.id,
    required this.name,
    required this.intro,
    required this.icon,
    required this.needsAccount,
    required this.hasDailyCard,
    required this.installed,
    this.serviceName,
    this.connection,
    this.kind = 'plugin',
    this.mine = false,
    this.needsFix = false,
    this.hasPlan = false,
    this.reminder,
    this.authorName,
    this.unavailable = false,
  });

  bool get isPlan => kind == 'plan';

  factory PluginSummary.fromJson(Map<String, dynamic> json) => PluginSummary(
        id: json['id'] as String,
        name: json['name'] as String,
        intro: json['intro'] as String,
        icon: PluginIcon.fromJson(json['icon'] as Map<String, dynamic>),
        needsAccount: json['needsAccount'] as bool? ?? false,
        hasDailyCard: json['hasDailyCard'] as bool? ?? false,
        installed: json['installed'] as bool? ?? false,
        serviceName: json['serviceName'] as String?,
        connection: PluginConnection.fromString(json['connection'] as String?),
        kind: json['kind'] as String? ?? 'plugin',
        mine: json['mine'] as bool? ?? false,
        needsFix: json['needsFix'] as bool? ?? false,
        hasPlan: json['hasPlan'] as bool? ?? false,
        reminder: PluginReminder.fromJson(json['reminder'] as Map<String, dynamic>?),
        authorName: json['authorName'] as String?,
        unavailable: json['unavailable'] == true,
      );

  /// installed や authorName など変えたいフィールドだけ渡す
  PluginSummary copyWith({bool? installed, String? authorName}) => PluginSummary(
        id: id,
        name: name,
        intro: intro,
        icon: icon,
        needsAccount: needsAccount,
        hasDailyCard: hasDailyCard,
        installed: installed ?? this.installed,
        serviceName: serviceName,
        connection: connection,
        kind: kind,
        mine: mine,
        needsFix: needsFix,
        hasPlan: hasPlan,
        reminder: reminder,
        authorName: authorName ?? this.authorName,
        unavailable: unavailable,
      );
}

/// 取密钥的页面、步骤和密钥在对方那里的叫法
class PluginKeyGuide {
  final String url, label;
  final List<String> steps;

  const PluginKeyGuide({required this.url, required this.label, required this.steps});

  factory PluginKeyGuide.fromJson(Map<String, dynamic> json) => PluginKeyGuide(
        url: json['url'] as String,
        label: json['label'] as String,
        steps: (json['steps'] as List<dynamic>).map((e) => e as String).toList(),
      );
}

/// 在自己的飞书里建应用来连接的一次进行中或刚失败的过程；给人看的字都是服务端按语言给的
class PluginAppFlow {
  /// 'waiting' | 'failed' | 'connected'
  final String state;
  final int step, totalSteps;
  final String title, text, openLabel, checkLabel;
  final String? notice, link, expiresText, retryLabel;
  /// 非 null：页面开着就过这么久查一次
  final int? pollAfterMs;

  const PluginAppFlow({
    required this.state,
    required this.step,
    required this.totalSteps,
    required this.title,
    required this.text,
    required this.openLabel,
    required this.checkLabel,
    this.notice,
    this.link,
    this.expiresText,
    this.retryLabel,
    this.pollAfterMs,
  });

  static PluginAppFlow? fromJson(Map<String, dynamic>? json) => json == null
      ? null
      : PluginAppFlow(
          state: json['state'] as String,
          step: json['step'] as int,
          totalSteps: json['totalSteps'] as int,
          title: json['title'] as String,
          text: json['text'] as String,
          openLabel: json['openLabel'] as String,
          checkLabel: json['checkLabel'] as String,
          notice: json['notice'] as String?,
          link: json['link'] as String?,
          expiresText: json['expiresText'] as String?,
          retryLabel: json['retryLabel'] as String?,
          pollAfterMs: json['pollAfterMs'] as int?,
        );
}

/// 走「自己建应用」办法的插件才有
class PluginAppConnect {
  final List<String> notes;
  final String buttonLabel, disconnectNote;
  final String? uninstallNote;
  final PluginAppFlow? flow;

  const PluginAppConnect({
    required this.notes,
    required this.buttonLabel,
    required this.disconnectNote,
    this.uninstallNote,
    this.flow,
  });

  static PluginAppConnect? fromJson(Map<String, dynamic>? json) => json == null
      ? null
      : PluginAppConnect(
          notes: (json['notes'] as List<dynamic>).cast<String>(),
          buttonLabel: json['buttonLabel'] as String,
          disconnectNote: json['disconnectNote'] as String,
          uninstallNote: json['uninstallNote'] as String?,
          flow: PluginAppFlow.fromJson(json['flow'] as Map<String, dynamic>?),
        );
}

/// 插件详情页完整信息（扁平 JSON，summary 字段从同一层读取）
class PluginDetail {
  final PluginSummary summary;
  final String description, dataLocation;
  final List<String> willDo, cannotDo;
  /// 想开始练时对秘书说的话；没有练习计划的、官方方案是 null
  final String? planStart;

  /// 填密钥连接的插件才有：怎么拿到密钥
  final PluginKeyGuide? keyGuide;
  /// 市场插件的附加信息（m- 开头的插件才有）
  final PluginMarketDetail? market;
  final PluginAppConnect? appConnect;

  const PluginDetail({
    required this.summary,
    required this.description,
    required this.dataLocation,
    required this.willDo,
    required this.cannotDo,
    this.planStart,
    this.keyGuide,
    this.market,
    this.appConnect,
  });

  factory PluginDetail.fromJson(Map<String, dynamic> json) => PluginDetail(
        summary: PluginSummary.fromJson(json),
        description: json['description'] as String,
        dataLocation: json['dataLocation'] as String,
        willDo: (json['willDo'] as List<dynamic>? ?? []).map((e) => e as String).toList(),
        cannotDo: (json['cannotDo'] as List<dynamic>? ?? []).map((e) => e as String).toList(),
        planStart: json['planStart'] as String?,
        keyGuide: json['keyGuide'] == null
            ? null
            : PluginKeyGuide.fromJson(json['keyGuide'] as Map<String, dynamic>),
        market: json['market'] is Map
            ? PluginMarketDetail.fromJson(json['market'] as Map<String, dynamic>)
            : null,
        appConnect: PluginAppConnect.fromJson(json['appConnect'] as Map<String, dynamic>?),
      );
}
