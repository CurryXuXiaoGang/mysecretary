import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/plugin_page.dart';
import '../services/api_service.dart';
import '../services/api_error.dart';

class PluginPageState {
  const PluginPageState({this.page, this.loading = false, this.error, this.busy = false});

  final PluginPageSpec? page;
  final bool loading;
  final String? error;
  final bool busy;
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
    state = const PluginPageState(loading: true);
    try {
      final page = await _api.getPluginPage(_pluginId);
      state = PluginPageState(page: page);
    } catch (e) {
      state = PluginPageState(error: errorMessageOf(e));
    }
  }

  /// 执行动作；busy 时直接返回 null；成功时返回 toast（可为 null）；失败时返回错误提示。
  Future<String?> runAction(PluginAction action, {String? text}) async {
    if (state.busy) return null;
    final currentPage = state.page;
    state = PluginPageState(page: currentPage, busy: true);
    try {
      final result = await _api.runPluginAction(
        _pluginId,
        action.id,
        payload: action.payload,
        text: text,
      );
      // 有新页面就替换，否则恢复到当前页（busy=false）
      state = PluginPageState(page: result.page ?? currentPage);
      return result.toast;
    } catch (e) {
      state = PluginPageState(page: currentPage);
      return errorMessageOf(e);
    }
  }
}

final pluginPageProvider =
    StateNotifierProvider.autoDispose.family<PluginPageNotifier, PluginPageState, String>(
  (ref, pluginId) => PluginPageNotifier(pluginId),
);
