import 'dart:convert';
import 'dart:io';
import 'package:mysecretary/models/recipe_draft.dart';

/// GET /plugins/builder 的真实返回（后端 recipe-purposes.ts 的输出，存在 test/fixtures 里）。
/// 后端改了例子，这里也要跟着换，四类例子才一直能认回自己的用途
Map<String, dynamic> builderJson([String language = 'zh']) =>
    jsonDecode(File('test/fixtures/plugin_builder_$language.json').readAsStringSync()) as Map<String, dynamic>;

/// POST /plugins/mine/preview 的真实返回，每类一份（"每天给我一条"写了三条内容，今天是 2026-12-24）
Map<String, dynamic> scenesJson(PurposeKind kind) => {'scenes': _scenes[kind.name]};

/// "下班三问"的最后一步
Map<String, dynamic> get afterWorkScenesJson => {'scenes': _scenes['afterWork']};

Map<String, dynamic> get _scenes =>
    jsonDecode(File('test/fixtures/plugin_scenes_zh.json').readAsStringSync()) as Map<String, dynamic>;

BuilderInfo builderInfo([String language = 'zh']) => BuilderInfo.fromJson(builderJson(language));

ExampleInfo exampleOf(PurposeKind kind, String id, {String language = 'zh'}) => builderInfo(language)
    .purposes
    .firstWhere((p) => p.kind == kind)
    .examples
    .firstWhere((e) => e.id == id);

/// 插件包里的俯卧撑计划，三段各 4 周（和原型 plugin-builder-app.html 画的一样）
Map<String, dynamic> planJson() => {
      'start': '开始练俯卧撑',
      'stages': [
        {
          'name': '打基础', 'weeks': 4, 'outcome': '一次能做 15 个跪姿的',
          'practices': [{'title': '跪姿俯卧撑', 'timesPerWeek': 3, 'minutes': 20, 'howTo': '膝盖着地，胸口贴近地面再撑起来'}],
        },
        {'name': '上强度', 'weeks': 4, 'outcome': '一次能做 12 个', 'practices': [{'title': '标准俯卧撑', 'timesPerWeek': 3, 'minutes': 20}]},
        {'name': '冲目标', 'weeks': 4, 'outcome': '一次能做 25 个', 'practices': [{'title': '递增组', 'timesPerWeek': 3, 'minutes': 20}]},
      ],
    };
