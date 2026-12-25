import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/plugin.dart';
import '../services/api_service.dart';
import 'language_provider.dart';

/// 插件目录的状态快照
class PluginsState {
  final List<PluginSummary> plugins;
  final bool loading;
  final String? error;

  const PluginsState({this.plugins = const [], this.loading = false, this.error});

  /// 已安装的插件子集
  List<PluginSummary> get installed => plugins.where((p) => p.installed).toList();

  /// 已安装的插件现在的连接状态；列表还没加载出来、没有安装的都是 null
  PluginConnection? connectionOf(String id) => installed.where((p) => p.id == id).firstOrNull?.connection;

  /// 已安装插件中是否有声明了每日卡片的
  bool get hasDailyCardPlugin => installed.any((p) => p.hasDailyCard);

  PluginsState copyWith({
    List<PluginSummary>? plugins,
    bool? loading,
    String? error,
    bool clearError = false,
  }) =>
      PluginsState(
        plugins: plugins ?? this.plugins,
        loading: loading ?? this.loading,
        error: clearError ? null : (error ?? this.error),
      );
}

/// 管理插件目录：加载、安装、卸载；失败时保持原状态并抛错
class PluginsNotifier extends StateNotifier<PluginsState> {
  final ApiService _api;

  // 请求按发出的先后编号，每一行只用最后发出的那次问到的：网络慢时，先发的可能后到
  int _sent = 0;
  int _listTurn = 0; // 现在的列表是第几次问到的
  final _rows = <String, (int, PluginSummary)>{}; // 详情页单独问到的那一行，和是第几次问的

  /// 构造时自动触发 load()，初始 state 为 loading: true；
  /// PluginListPage / PluginDrawer 均为 ConsumerWidget，不需要手动调用 load()
  PluginsNotifier({ApiService? api})
      : _api = api ?? ApiService(),
        super(const PluginsState(loading: true)) {
    load(); // ignore: discarded_futures
  }

  /// 从服务端拉取目录（带当前用户安装状态）
  Future<void> load() async {
    final turn = ++_sent;
    state = state.copyWith(loading: true, clearError: true);
    try {
      _apply(turn, await _api.getPlugins());
    } catch (e) {
      if (!mounted || turn < _listTurn) return;
      state = state.copyWith(loading: false, error: e.toString());
    }
  }

  void _apply(int turn, List<PluginSummary> plugins) {
    if (!mounted || turn < _listTurn) return; // 已被 dispose（切换账户 / 容器销毁），或者后发的列表先到了
    _listTurn = turn;
    state = PluginsState(plugins: [
      for (final p in plugins)
        if (_rows[p.id] case (final at, final row) when at > turn) row else p,
    ]);
  }

  /// 取一个插件的详情，顺便换掉列表里的这一行：授权过期要等用到时服务端才发现（比如打开插件页），
  /// 列表是在那之前取的，还写着已连接
  Future<PluginDetail> fetchDetail(String id) async {
    final turn = ++_sent;
    final detail = await _api.getPlugin(id);
    if (mounted && turn > _listTurn && turn > (_rows[id]?.$1 ?? 0)) {
      _rows[id] = (turn, detail.summary);
      state = state.copyWith(plugins: [for (final p in state.plugins) p.id == id ? detail.summary : p]);
    }
    return detail;
  }

  /// 安装插件；成功后刷新目录；失败时抛错，状态不变
  Future<void> install(String id) async {
    await _api.installPlugin(id);
    final turn = ++_sent;
    _apply(turn, await _api.getPlugins());
  }

  /// 卸载插件；成功后刷新目录；失败时抛错，状态不变
  Future<void> uninstall(String id) async {
    await _api.uninstallPlugin(id);
    final turn = ++_sent;
    _apply(turn, await _api.getPlugins());
  }
}

final pluginsProvider = StateNotifierProvider<PluginsNotifier, PluginsState>((ref) {
  final notifier = PluginsNotifier();
  // 插件名和简介是服务端按语言给的，切换语言后重新拉一次目录
  ref.listen<String>(languageProvider.select((s) => s.code), (previous, next) {
    // mounted 检查在 microtask 内部，避免 pluginsProvider 被 invalidate 后旧 notifier 已 dispose
    if (previous != null && previous != next) Future.microtask(() { if (notifier.mounted) notifier.load(); });
  });
  return notifier;
});
