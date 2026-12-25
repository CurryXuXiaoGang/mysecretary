import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/plugin_page.dart';
import '../services/api_service.dart';
import '../services/api_error.dart';

class PluginPageState {
  const PluginPageState({this.page, this.loading = false, this.error, this.busy = false, this.version = 0});

  final PluginPageSpec? page;
  final bool loading;
  final String? error;
  final bool busy;

  /// 收到过几份页面，内容和上一份一样也算；只有提示、失败、加载中都不变。
  /// 插件页看它变了就从头画：输入框清空，回到顶部
  final int version;
}

class PluginPageNotifier extends StateNotifier<PluginPageState> {
  PluginPageNotifier(this._pluginId, {ApiService? api})
      : _api = api ?? ApiService(),
        super(const PluginPageState(loading: true)) {
    load(); // 构造时立即加载
  }

  final String _pluginId;
  final ApiService _api;

  Future<void> load() async {
    state = PluginPageState(loading: true, version: state.version);
    try {
      final page = await _api.getPluginPage(_pluginId);
      if (!mounted) return; // 结果回来时已经离开这一页
      state = PluginPageState(page: page, version: state.version + 1);
    } catch (e) {
      if (!mounted) return;
      state = PluginPageState(error: errorMessageOf(e), version: state.version);
    }
  }

  /// 执行动作；busy 时直接返回 null；成功时返回 toast（可为 null）；失败时返回错误提示。
  /// 结果回来时已经离开这一页的，丢掉，返回 null
  Future<String?> runAction(PluginAction action, {String? text}) async {
    if (state.busy) return null;
    final before = state;
    state = PluginPageState(page: before.page, version: before.version, busy: true);
    try {
      final result = await _api.runPluginAction(
        _pluginId,
        action.id,
        payload: action.payload,
        text: text,
      );
      if (!mounted) return null;
      final page = result.page;
      // 没有新页面就恢复到动作之前（busy=false）
      state = page == null ? before : PluginPageState(page: page, version: before.version + 1);
      return result.toast;
    } catch (e) {
      if (!mounted) return null;
      state = before;
      return errorMessageOf(e);
    }
  }
}

final pluginPageProvider =
    StateNotifierProvider.autoDispose.family<PluginPageNotifier, PluginPageState, String>(
  (ref, pluginId) => PluginPageNotifier(pluginId),
);
