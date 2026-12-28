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
