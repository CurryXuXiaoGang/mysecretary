import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/recipe_draft.dart';
import '../services/api_service.dart';

/// 插件构建器信息（模板列表、颜色列表、字数限制、是否可以新建）
/// 列表页用它决定是否显示"新建插件"按钮。
final pluginBuilderInfoProvider = FutureProvider<BuilderInfo>(
  (ref) => ApiService().getPluginBuilder(),
);
