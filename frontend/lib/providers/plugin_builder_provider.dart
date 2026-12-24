import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/recipe_draft.dart';
import '../services/api_service.dart';
import 'language_provider.dart';

/// 新建插件要的信息（四类用途和例子、颜色、上限、能不能新建）
/// 列表页用它决定是否显示"新建插件"按钮。用途和例子的文字跟界面语言走，所以切换语言后重新取
final pluginBuilderInfoProvider = FutureProvider<BuilderInfo>((ref) {
  ref.watch(languageProvider.select((s) => s.code));
  return ApiService().getPluginBuilder();
});
