import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/plugin.dart';
import '../models/plugin_market.dart';
import '../services/api_error.dart';
import '../services/api_service.dart';

/// 市场列表的状态快照
class MarketState {
  final List<PluginSummary> items;
  final bool canReview;
  final int pending;
  final int reports;
  final bool loading;
  final String? error;

  const MarketState({
    this.items = const [],
    this.canReview = false,
    this.pending = 0,
    this.reports = 0,
    this.loading = false,
    this.error,
  });

  MarketState copyWith({
    List<PluginSummary>? items,
    bool? canReview,
    int? pending,
    int? reports,
    bool? loading,
    String? error,
    bool clearError = false,
  }) =>
      MarketState(
        items: items ?? this.items,
        canReview: canReview ?? this.canReview,
        pending: pending ?? this.pending,
        reports: reports ?? this.reports,
        loading: loading ?? this.loading,
        error: clearError ? null : (error ?? this.error),
      );
}

/// 插件市场目录 provider
class MarketNotifier extends StateNotifier<MarketState> {
  final ApiService _api;

  MarketNotifier({ApiService? api})
      : _api = api ?? ApiService(),
        super(const MarketState(loading: true)) {
    load(); // ignore: discarded_futures
  }

  Future<void> load() async {
    state = state.copyWith(loading: true, clearError: true);
    try {
      final resp = await _api.getMarket();
      if (!mounted) return;
      state = MarketState(
        items: resp.items,
        canReview: resp.canReview,
        pending: resp.pending,
        reports: resp.reports,
      );
    } catch (e) {
      if (!mounted) return;
      state = state.copyWith(loading: false, error: errorMessageOf(e));
    }
  }
}

final marketProvider = StateNotifierProvider.autoDispose<MarketNotifier, MarketState>(
  (_) => MarketNotifier(),
);

/// 作者自己插件的市场状态（按 pluginId 分开取）
final myMarketStatusProvider = FutureProvider.autoDispose.family<MyMarketStatus, String>((ref, pluginId) async {
  return ApiService().getMyMarketStatus(pluginId);
});
