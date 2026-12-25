import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/plugin.dart';
import '../models/plugin_page.dart';
import '../services/api_service.dart';
import '../services/api_error.dart';
import 'plugins_provider.dart';

class PluginPageState {
  const PluginPageState({
    this.page,
    this.loading = false,
    this.error,
    this.busy = false,
    this.version = 0,
    this.fromAction = false,
  });

  final PluginPageSpec? page;
  final bool loading;
  final String? error;
  final bool busy;

  /// 收到过几份页面，内容和上一份一样也算；只有提示、失败、加载中都不变。
  /// 插件页看它变了就从头画：输入框清空，回到顶部
  final int version;

  /// 这一份是动作换来的，不是打开时或重新取来的
  final bool fromAction;

  PluginPageState withBusy(bool busy) => PluginPageState(
      page: page, loading: loading, error: error, busy: busy, version: version, fromAction: fromAction);
}

class PluginPageNotifier extends StateNotifier<PluginPageState> {
  PluginPageNotifier(this._pluginId, {ApiService? api})
      : _api = api ?? ApiService(),
        super(const PluginPageState(loading: true)) {
    load(); // 构造时立即加载
  }

  final String _pluginId;
  final ApiService _api;
  int _loads = 0;

  /// 取页面。动作可能还没有结果，busy 照旧；几次叠在一起时只认最后一次的
  Future<void> load() async {
    final turn = ++_loads;
    state = PluginPageState(loading: true, busy: state.busy, version: state.version);
    try {
      final page = await _api.getPluginPage(_pluginId);
      if (!mounted || turn != _loads) return; // 已经离开这一页，或者之后又取过
      state = PluginPageState(page: page, busy: state.busy, version: state.version + 1);
    } catch (e) {
      if (!mounted || turn != _loads) return;
      state = PluginPageState(error: errorMessageOf(e), busy: state.busy, version: state.version);
    }
  }

  /// 账号已经连上了：页面还停在"去连接"的提示上（有打开详情页的按钮），或者上次没取到，就重新取。
  /// 正常的页面不动，上面可能正写着字
  void refreshConnectPrompt() {
    final buttons = state.page?.blocks.whereType<ButtonsBlock>().expand((b) => b.buttons);
    if (buttons == null || buttons.any((b) => b.action.id == 'app:open_detail')) load();
  }

  /// 执行动作；busy 时直接返回 null；成功时返回 toast（可为 null）；失败时返回错误提示。
  /// 结果回来时已经离开这一页的，丢掉，返回 null
  Future<String?> runAction(PluginAction action, {String? text}) async {
    if (state.busy) return null;
    state = state.withBusy(true);
    try {
      final result = await _api.runPluginAction(
        _pluginId,
        action.id,
        payload: action.payload,
        text: text,
      );
      if (!mounted) return null;
      final page = result.page;
      // 等结果时页面可能又取过一次，所以都接着现在的状态改，不退回动作之前
      state = page == null
          ? state.withBusy(false)
          : PluginPageState(page: page, version: state.version + 1, fromAction: true);
      return result.toast;
    } catch (e) {
      if (!mounted) return null;
      state = state.withBusy(false);
      return errorMessageOf(e);
    }
  }
}

final pluginPageProvider =
    StateNotifierProvider.autoDispose.family<PluginPageNotifier, PluginPageState, String>((ref, pluginId) {
  final notifier = PluginPageNotifier(pluginId);
  // 插件页可能一直留在详情页后面，连上账号之后要更新。列表刚加载出来（before 是 null）不算变了。
  // 授权过期、在别处断开了都不动：页面上可能正写着、或者正显示着没记下的那条笔记。在详情页断开的由那边更新
  ref.listen(pluginsProvider.select((s) => s.connectionOf(pluginId)), (before, now) {
    if (before != null && now == PluginConnection.connected) notifier.refreshConnectPrompt();
  });
  return notifier;
});
