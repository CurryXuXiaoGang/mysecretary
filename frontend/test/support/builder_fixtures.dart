import 'dart:convert';
import 'dart:io';
import 'package:mysecretary/models/recipe_draft.dart';

/// GET /plugins/builder 的真实返回（后端 recipe-purposes.ts 的输出，存在 test/fixtures 里）。
/// 后端改了例子，这里也要跟着换，四类例子才一直能认回自己的用途
Map<String, dynamic> builderJson([String language = 'zh']) =>
    jsonDecode(File('test/fixtures/plugin_builder_$language.json').readAsStringSync()) as Map<String, dynamic>;

BuilderInfo builderInfo([String language = 'zh']) => BuilderInfo.fromJson(builderJson(language));

ExampleInfo exampleOf(PurposeKind kind, String id, {String language = 'zh'}) => builderInfo(language)
    .purposes
    .firstWhere((p) => p.kind == kind)
    .examples
    .firstWhere((e) => e.id == id);
