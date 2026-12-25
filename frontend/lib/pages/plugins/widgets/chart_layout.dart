import 'dart:math' as math;
import 'dart:ui';
import '../../../models/plugin_page.dart';

/// 图上文字占的地方，按字号量好：左边的刻度、下面的日期、格子上面的星期
class ChartLabels {
  const ChartLabels({required this.left, required this.bottom, required this.top});

  final double left, bottom, top;
}

/// 图里每一天画在哪。只算位置，不碰颜色和文字，画图、点选、读屏都用它
class ChartLayout {
  ChartLayout(this.chart, double width, this.labels) {
    if (chart.kind == ChartKind.month) {
      final cell = math.min(maxCell, (width - 6 * cellGap) / 7);
      final height = labels.top + rows * (cell + cellGap) - cellGap;
      plot = Rect.fromLTRB(0, labels.top, 7 * (cell + cellGap) - cellGap, height);
      size = Size(width, height);
    } else {
      // 最高的刻度上面、折线最后一个点右边，各留半个点的地方
      plot = Rect.fromLTRB(labels.left, dotRadius, width - (chart.kind == ChartKind.line ? dotRadius : 0), plotHeight);
      size = Size(width, plotHeight + labels.bottom);
    }
  }

  static const plotHeight = 140.0;
  static const maxBar = 24.0;
  static const maxCell = 40.0;
  static const cellGap = 4.0;
  static const dotRadius = 4.5;

  final ChartBlock chart;
  final ChartLabels labels;

  /// 画线、柱子、格子的那一块；[size] 还包括旁边的文字
  late final Rect plot;
  late final Size size;

  /// 第一天是星期几，周一是 0：格子前面空几格
  int get _lead => chart.from.weekday - 1;

  int get rows => ((_lead + chart.days) / 7).ceil();

  /// 要画几个格子：从第一天到最后一周的周日
  int get cells => rows * 7 - _lead;

  double yOf(double value) {
    final (low, high) = (chart.ticks.first, chart.ticks.last);
    return plot.bottom - plot.height * (value - low) / (high - low);
  }

  double get _slot => plot.width / (chart.kind == ChartKind.line ? math.max(1, chart.days - 1) : chart.days);

  /// 折线上第 [index] 天（从 0 起）的点
  Offset pointOf(int index, double value) => Offset(plot.left + _slot * index, yOf(value));

  /// 柱子：从 0 长到这个数，负数往下
  Rect barOf(int index, double value) {
    final width = math.min(maxBar, _slot * 0.68);
    final left = plot.left + _slot * index + (_slot - width) / 2;
    final (a, b) = (yOf(0), yOf(value));
    return Rect.fromLTRB(left, math.min(a, b), left + width, math.max(a, b));
  }

  /// 手指落在哪一天。整条竖带都算那一天，不用点中线；折线上取最近的有数的那天；格子上还没到的日子是 null
  DateTime? dayAt(Offset at) {
    switch (chart.kind) {
      case ChartKind.line:
        double far(DateTime day) => (pointOf(_indexOf(day), 0).dx - at.dx).abs();
        return chart.points.isEmpty ? null : chart.points.keys.reduce((a, b) => far(b) < far(a) ? b : a);
      case ChartKind.bar:
        return chart.dayAt(((at.dx - plot.left) / _slot).floor().clamp(0, chart.days - 1));
      case ChartKind.month:
        final index = Iterable<int>.generate(chart.days).where((i) => cellOf(i).inflate(cellGap / 2).contains(at)).firstOrNull;
        return index == null ? null : chart.dayAt(index);
    }
  }

  /// 那一天的提示指着哪里：点、柱子顶上（没记的在 0 那条线上）、格子上边
  Offset anchorOf(DateTime day) {
    final index = _indexOf(day);
    return switch (chart.kind) {
      ChartKind.line => pointOf(index, chart.points[day] ?? chart.ticks.first),
      ChartKind.bar => barOf(index, chart.points[day] ?? 0).topCenter,
      ChartKind.month => cellOf(index).topCenter,
    };
  }

  int _indexOf(DateTime day) => day.difference(chart.from).inDays;

  /// 格子：一行一周；最后一周还没到的日子也有位置
  Rect cellOf(int index) {
    final step = (plot.width + cellGap) / 7;
    final at = _lead + index;
    return Rect.fromLTWH(plot.left + at % 7 * step, plot.top + at ~/ 7 * step, step - cellGap, step - cellGap);
  }
}
