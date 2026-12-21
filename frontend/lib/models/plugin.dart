import 'package:flutter/material.dart' show Color;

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

  const PluginSummary({
    required this.id,
    required this.name,
    required this.intro,
    required this.icon,
    required this.needsAccount,
    required this.hasDailyCard,
    required this.installed,
  });

  factory PluginSummary.fromJson(Map<String, dynamic> json) => PluginSummary(
        id: json['id'] as String,
        name: json['name'] as String,
        intro: json['intro'] as String,
        icon: PluginIcon.fromJson(json['icon'] as Map<String, dynamic>),
        needsAccount: json['needsAccount'] as bool? ?? false,
        hasDailyCard: json['hasDailyCard'] as bool? ?? false,
        installed: json['installed'] as bool? ?? false,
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
