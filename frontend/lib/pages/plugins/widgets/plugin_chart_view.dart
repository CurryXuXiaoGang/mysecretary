import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:intl/intl.dart' show DateFormat;
import '../../../models/plugin_page.dart';
import '../../../theme/app_theme.dart';
import 'chart_layout.dart';

/// 记过的内容画成的图：大字、小字和说明在上，折线、柱子或格子在下。
/// 插件页、聊天卡片、新建最后一步共用，外边距由用的地方给
class PluginChartView extends StatelessWidget {
  const PluginChartView({super.key, required this.chart});

  final ChartBlock chart;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final small = AppText.caption.copyWith(color: c.textSecondary);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (chart.title != null) Text(chart.title!, style: AppText.captionStrong.copyWith(color: c.textSecondary)),
        Text.rich(TextSpan(
          text: chart.value,
          style: AppText.title.copyWith(color: c.textPrimary),
          children: [if (chart.suffix != null) TextSpan(text: ' ${chart.suffix}', style: small)],
        )),
        if (chart.note != null) Text(chart.note!, style: small),
        const SizedBox(height: 8),
        LayoutBuilder(builder: (context, box) => _Plot(chart: chart, width: box.maxWidth)),
      ],
    );
  }
}

/// 刻度和每天的数怎么写：整数不带 .0
String chartNumber(double n) => n == n.roundToDouble() ? n.toStringAsFixed(0) : '$n';

String _monthDay(DateTime day) => DateFormat('MM-dd').format(day);

class _Plot extends StatelessWidget {
  const _Plot({required this.chart, required this.width});

  final ChartBlock chart;
  final double width;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final scaler = MediaQuery.textScalerOf(context);
    // 和 Text 一样并上外面的样式：量出来的宽度才包括主题里的字间距
    final style = DefaultTextStyle.of(context).style.merge(AppText.micro.copyWith(color: c.textWeak));
    Size measure(String text) => (TextPainter(
          text: TextSpan(text: text, style: style),
          textDirection: TextDirection.ltr,
          textScaler: scaler,
        )..layout())
            .size;
    final isMonth = chart.kind == ChartKind.month;
    final line = measure('0').height;
    final layout = ChartLayout(chart, width, ChartLabels(
      left: isMonth ? 0 : chart.ticks.map((t) => measure(chartNumber(t)).width).fold(0.0, math.max) + 6,
      bottom: line + 4,
      top: line + 4,
    ));
    Widget label(String text, {TextStyle? as}) => Text(text, maxLines: 1, softWrap: false, style: as ?? style);

    return SizedBox.fromSize(
      key: const ValueKey('chart-plot'),
      size: layout.size,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          CustomPaint(size: layout.size, painter: _ChartPainter(layout, c)),
          if (isMonth) ...[
            for (final (i, name) in _weekdays(context).indexed)
              Positioned.fromRect(
                rect: Rect.fromLTWH(layout.cellOf(0).width * i + ChartLayout.cellGap * i, 0, layout.cellOf(0).width, line),
                child: Center(child: label(name)),
              ),
            for (var i = 0; i < layout.rows * 7 - (chart.from.weekday - 1); i++)
              if (chart.points[chart.dayAt(i)] != 1)
                Positioned.fromRect(
                  rect: layout.cellOf(i),
                  child: Center(
                    child: FittedBox(fit: BoxFit.scaleDown, child: label('${chart.dayAt(i).day}', as: style.copyWith(color: c.textSecondary))),
                  ),
                ),
          ] else ...[
            for (final t in chart.ticks)
              Positioned(
                right: width - layout.plot.left + 6,
                top: layout.yOf(t) - line / 2,
                child: label(chartNumber(t)),
              ),
            Positioned(left: layout.plot.left, bottom: 0, child: label(_monthDay(chart.from))),
            Positioned(right: 0, bottom: 0, child: label(_monthDay(chart.to))),
          ],
        ],
      ),
    );
  }

  /// 一周从周一排起；intl 里的星期从周日开始
  List<String> _weekdays(BuildContext context) {
    final names = DateFormat.E(Localizations.localeOf(context).toString()).dateSymbols.STANDALONENARROWWEEKDAYS;
    return [...names.skip(1), names.first];
  }
}

class _ChartPainter extends CustomPainter {
  _ChartPainter(this.layout, this.colors);

  final ChartLayout layout;
  final AppColors colors;

  @override
  void paint(Canvas canvas, Size size) {
    final chart = layout.chart;
    final days = [for (final MapEntry(key: day, :value) in chart.points.entries) (day.difference(chart.from).inDays, value)];
    if (chart.kind == ChartKind.month) return _paintCells(canvas);
    final grid = Paint()..color = colors.border;
    for (final t in chart.ticks) {
      canvas.drawLine(Offset(layout.plot.left, layout.yOf(t)), Offset(size.width, layout.yOf(t)), grid);
    }
    if (chart.kind == ChartKind.bar) {
      final fill = Paint()..color = colors.primary;
      for (final (i, value) in days) {
        final bar = layout.barOf(i, value);
        // 只有离 0 远的那一头是圆角
        const round = Radius.circular(4);
        canvas.drawRRect(
          value < 0
              ? RRect.fromRectAndCorners(bar, bottomLeft: round, bottomRight: round)
              : RRect.fromRectAndCorners(bar, topLeft: round, topRight: round),
          fill,
        );
      }
      return;
    }
    if (days.isEmpty) return;
    final points = [for (final (i, value) in days) layout.pointOf(i, value)];
    if (points.length > 1) {
      canvas.drawPath(
        Path()..addPolygon(points, false),
        Paint()
          ..color = colors.primary
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round,
      );
    }
    canvas.drawCircle(points.last, ChartLayout.dotRadius, Paint()..color = colors.primary);
  }

  void _paintCells(Canvas canvas) {
    final chart = layout.chart;
    for (var i = 0; i < layout.rows * 7 - (chart.from.weekday - 1); i++) {
      final cell = layout.cellOf(i);
      final box = RRect.fromRectAndRadius(cell, const Radius.circular(AppRadius.smValue));
      // 哪天算还没到看图上的最后一天，不看手机今天几号：聊天里的图过几天再看，还是当时的样子
      if (i >= chart.days) {
        canvas.drawRRect(box.deflate(0.5), Paint()..color = colors.border..style = PaintingStyle.stroke);
        continue;
      }
      final done = chart.points[chart.dayAt(i)] == 1;
      canvas.drawRRect(box, Paint()..color = done ? colors.primary : colors.border);
      if (!done) continue;
      final s = cell.width;
      canvas.drawPath(
        Path()
          ..moveTo(cell.left + s * 0.3, cell.top + s * 0.52)
          ..lineTo(cell.left + s * 0.45, cell.top + s * 0.67)
          ..lineTo(cell.left + s * 0.7, cell.top + s * 0.37),
        Paint()
          ..color = colors.onPrimary
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round,
      );
    }
  }

  @override
  bool shouldRepaint(_ChartPainter old) => old.layout.chart != layout.chart || old.layout.size != layout.size || old.colors != colors;
}
