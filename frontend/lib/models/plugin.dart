import 'package:flutter/material.dart' show Color;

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
      );

  /// 只改 installed，其他字段原样保留
  PluginSummary copyWith({bool? installed}) => PluginSummary(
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
      );
}

/// 插件详情页完整信息（扁平 JSON，summary 字段从同一层读取）
class PluginDetail {
  final PluginSummary summary;
  final String description, dataLocation;
  final List<String> willDo, cannotDo;

  const PluginDetail({
    required this.summary,
    required this.description,
    required this.dataLocation,
    required this.willDo,
    required this.cannotDo,
  });

  factory PluginDetail.fromJson(Map<String, dynamic> json) => PluginDetail(
        summary: PluginSummary.fromJson(json),
        description: json['description'] as String,
        dataLocation: json['dataLocation'] as String,
        willDo: (json['willDo'] as List<dynamic>? ?? []).map((e) => e as String).toList(),
        cannotDo: (json['cannotDo'] as List<dynamic>? ?? []).map((e) => e as String).toList(),
      );
}
