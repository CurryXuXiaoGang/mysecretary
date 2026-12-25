import 'package:mysecretary/models/plugin_page.dart';

/// 三种图的示例，今天是 2026-12-25 星期五；数和文字照后端 recipe-chart.ts 真的会给的
ChartBlock chartOf(Map<String, dynamic> json) => PluginBlock.fromJson({'type': 'chart', ...json}) as ChartBlock;

const _weights = [
  64.0, 64.1, null, 63.9, 63.7, null, 63.8, 63.5, 63.6, 63.4, null, null, 63.5, 63.2, 63.1, //
  63.3, 63.0, null, 62.9, 63.0, 62.8, 62.7, null, 62.9, 62.6, 62.5, 62.6, null, 62.4, null,
];
const _cups = [6, 5, 7, null, 8, 6, 4, 6, null, 7, 5, 6, 8, 3];

/// 5 周里没做的日子，从 11-23 数起第几天；12-23 记了"否"，最后一天是还没打卡的今天
const _missed = [3, 6, 11, 12, 17, 20, 27, 30, 32];

List<Map<String, dynamic>> pointsFrom(String first, List<num?> values) => [
      for (final (i, v) in values.indexed)
        if (v != null)
          {'day': DateTime.parse('${first}T00:00:00Z').add(Duration(days: i)).toIso8601String().substring(0, 10), 'value': v},
    ];

final weightJson = <String, dynamic>{
  'kind': 'line', 'value': '62.4', 'suffix': '公斤', 'unit': '公斤', 'note': '12-24，比 11-26 少了 1.6 公斤',
  'from': '2026-11-26', 'to': '2026-12-25', 'ticks': [62, 63, 64, 65], 'points': pointsFrom('2026-11-26', _weights),
};

final waterJson = <String, dynamic>{
  'kind': 'bar', 'value': '5.9', 'suffix': '杯一天', 'unit': '杯', 'note': '最近 14 天一共 71 杯，记了 12 天',
  'from': '2026-12-12', 'to': '2026-12-25', 'ticks': [0, 5, 10], 'points': pointsFrom('2026-12-12', _cups),
};

final checkinJson = <String, dynamic>{
  'kind': 'month', 'value': '1', 'suffix': '天连续', 'note': '最近 5 周做了 24 天', 'from': '2026-11-23', 'to': '2026-12-25',
  'points': [
    ...pointsFrom('2026-11-23', [for (var i = 0; i < 33; i++) _missed.contains(i) ? null : 1]),
    {'day': '2026-12-23', 'value': 0},
  ]..sort((a, b) => (a['day'] as String).compareTo(b['day'] as String)),
};
