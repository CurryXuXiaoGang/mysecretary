import 'plugin.dart';

/// 插件市场接口返回体
class MarketResponse {
  final List<PluginSummary> items;
  final bool canReview;
  final int pending;
  final int reports;

  const MarketResponse({
    required this.items,
    required this.canReview,
    required this.pending,
    required this.reports,
  });

  factory MarketResponse.fromJson(Map<String, dynamic> json) => MarketResponse(
        items: (json['items'] as List<dynamic>)
            .map((e) => PluginSummary.fromJson(e as Map<String, dynamic>))
            .toList(),
        canReview: json['canReview'] as bool? ?? false,
        pending: json['pending'] as int? ?? 0,
        reports: json['reports'] as int? ?? 0,
      );
}

/// 作者自己的这个插件在市场上的状态
class MyMarketStatus {
  /// 市场上的编号（m- 开头），还没提交过时为 null
  final String? id;

  /// none | listed | delisted | blocked
  final String state;

  /// 有待审的提交（包括第一次提交和新版本）
  final bool pending;

  /// 被拒时的原因
  final String? rejectReason;

  /// 被管理员下架时的原因
  final String? blockReason;

  /// 上次填的作者名，用来预填输入框
  final String? authorName;

  const MyMarketStatus({
    this.id,
    required this.state,
    required this.pending,
    this.rejectReason,
    this.blockReason,
    this.authorName,
  });

  factory MyMarketStatus.fromJson(Map<String, dynamic> json) => MyMarketStatus(
        id: json['id'] as String?,
        state: json['state'] as String? ?? 'none',
        pending: json['pending'] as bool? ?? false,
        rejectReason: json['rejectReason'] as String?,
        blockReason: json['blockReason'] as String?,
        authorName: json['authorName'] as String?,
      );
}

/// 市场插件的附加信息（PluginDetail.market 字段）
class PluginMarketDetail {
  final String authorName;

  /// listed | delisted | blocked
  final String state;

  /// blocked 时的原因，可为 null
  final String? reason;

  const PluginMarketDetail({
    required this.authorName,
    required this.state,
    this.reason,
  });

  factory PluginMarketDetail.fromJson(Map<String, dynamic> json) => PluginMarketDetail(
        authorName: json['authorName'] as String,
        state: json['state'] as String,
        reason: json['reason'] as String?,
      );
}
