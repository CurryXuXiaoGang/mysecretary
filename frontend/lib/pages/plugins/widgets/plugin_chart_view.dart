import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:intl/intl.dart' show DateFormat;
import '../../../l10n/app_localizations.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../models/plugin_page.dart';
import '../../../theme/app_theme.dart';
import '../../../widgets/copy_actions.dart';
import 'chart_layout.dart';

/// 记过的内容画成的图：大字、小字和说明在上，折线、柱子或格子在下；点一天看那天的数，长按复制上面的文字。
/// 插件页、聊天卡片、新建最后一步共用，外边距由用的地方给
class PluginChartView extends StatelessWidget {
  const PluginChartView({super.key, required this.chart});

  final ChartBlock chart;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final small = AppText.caption.copyWith(color: c.textSecondary);
    return Semantics(
      container: true,
      label: _spoken(context.l10n),
      // 长按也接住：不然会落到外面的聊天气泡上，复制的是整条消息
      child: CopyOnLongPress(text: chart.copyText, child: ExcludeSemantics(child: _content(c, small))),
    );
  }

  Widget _content(AppColors c, TextStyle small) => Column(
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

  /// 读屏念的：图上面的文字，再加每天的数
  String _spoken(AppLocalizations l) => [
        chart.copyText,
        for (final day in chart.points.keys) '${_monthDay(day)} ${_said(l, chart, day)}',
      ].join('\n');
}

/// 刻度和每天的数怎么写：整数不带 .0
String chartNumber(double n) => n == n.roundToDouble() ? n.toStringAsFixed(0) : '$n';

String _monthDay(DateTime day) => DateFormat('MM-dd').format(day);

/// 那一天的数怎么说；没有数的是没记
String _said(AppLocalizations l, ChartBlock chart, DateTime day) {
  final value = chart.points[day];
  if (value == null) return l.pluginChartEmpty;
  if (chart.kind == ChartKind.month) return value == 1 ? l.pluginChartDone : l.pluginChartNotDone;
  return chart.unit == null ? chartNumber(value) : '${chartNumber(value)} ${chart.unit}';
}

class _Plot extends StatefulWidget {
  const _Plot({required this.chart, required this.width});

  final ChartBlock chart;
  final double width;

  @override
  State<_Plot> createState() => _PlotState();
}

class _PlotState extends State<_Plot> {
  /// 点着的是哪天。松手不收，看得清；点别的日子就换，再点一次或者点图外面才收
  DateTime? _picked;

  @override
  void didUpdateWidget(_Plot old) {
    super.didUpdateWidget(old);
    if (old.chart != widget.chart) _picked = null;
  }

  @override
  Widget build(BuildContext context) {
    final _Plot(:chart, :width) = widget;
    final c = context.colors;
    final scaler = MediaQuery.textScalerOf(context);
    // 和 Text 一样并上外面的样式、跟着系统的粗体设置：量出来的宽度才和画出来的一样
    var style = DefaultTextStyle.of(context).style.merge(AppText.micro.copyWith(color: c.textWeak));
    if (MediaQuery.boldTextOf(context)) style = style.copyWith(fontWeight: FontWeight.bold);
    Size measure(String text) {
      final painter = TextPainter(text: TextSpan(text: text, style: style), textDirection: TextDirection.ltr, textScaler: scaler)..layout();
      final size = painter.size;
      painter.dispose();
      return size;
    }
    final isMonth = chart.kind == ChartKind.month;
    final line = measure('0').height;
    final layout = ChartLayout(chart, width, ChartLabels(
      left: isMonth ? 0 : chart.ticks.map((t) => measure(chartNumber(t)).width).fold(0.0, math.max) + 6,
      bottom: line + 4,
      top: line + 4,
    ));
    Widget label(String text, {TextStyle? as}) => Text(text, maxLines: 1, softWrap: false, style: as ?? style);

    void pick(Offset at, {required bool again}) {
      final day = layout.dayAt(at);
      if (day == null) return;
      setState(() => _picked = again && day == _picked ? null : day);
    }

    // 只接点按和横着滑：竖着滑要留给页面滚动
    return TapRegion(
      onTapOutside: (_) {
        if (_picked != null) setState(() => _picked = null);
      },
      child: GestureDetector(
        key: const ValueKey('chart-plot'),
        behavior: HitTestBehavior.opaque,
        onTapUp: (d) => pick(d.localPosition, again: true),
        onHorizontalDragStart: isMonth ? null : (d) => pick(d.localPosition, again: false),
        onHorizontalDragUpdate: isMonth ? null : (d) => pick(d.localPosition, again: false),
        child: SizedBox.fromSize(
          size: layout.size,
          child: Stack(
            clipBehavior: Clip.none,
            children: [
              CustomPaint(size: layout.size, painter: _ChartPainter(layout, c, _picked)),
              if (isMonth) ...[
                for (final (i, name) in _weekdays(context).indexed)
                  Positioned.fromRect(
                    rect: Rect.fromLTWH(layout.cellOf(0).width * i + ChartLayout.cellGap * i, 0, layout.cellOf(0).width, line),
                    child: Center(child: label(name)),
                  ),
                for (var i = 0; i < layout.cells; i++)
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
                // 字很大、刻度又很长时两个日期放不下：各缩小一点，不叠在一起
                Positioned(
                  left: layout.plot.left,
                  right: 0,
                  bottom: 0,
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Flexible(child: FittedBox(fit: BoxFit.scaleDown, child: label(_monthDay(chart.from)))),
                      const SizedBox(width: 8),
                      Flexible(child: FittedBox(fit: BoxFit.scaleDown, child: label(_monthDay(chart.to)))),
                    ],
                  ),
                ),
              ],
              if (_picked case final day?)
                Positioned.fill(
                  child: IgnorePointer(
                    child: CustomSingleChildLayout(
                      delegate: _TipPlace(layout.anchorOf(day)),
                      child: Container(
                        key: const ValueKey('chart-tip'),
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(color: c.ink, borderRadius: AppRadius.sm),
                        child: Text.rich(TextSpan(
                          style: AppText.captionStrong.copyWith(color: c.onInk),
                          text: _said(context.l10n, chart, day),
                          children: [TextSpan(text: '  ${_monthDay(day)}', style: AppText.caption.copyWith(color: c.onInkWeak))],
                        )),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }

  /// 一周从周一排起；intl 里的星期从周日开始
  List<String> _weekdays(BuildContext context) {
    final names = DateFormat.E(Localizations.localeOf(context).toString()).dateSymbols.STANDALONENARROWWEEKDAYS;
    return [...names.skip(1), names.first];
  }
}

/// 提示放在那一天的上方；靠边时往里收，不出图的左右边
class _TipPlace extends SingleChildLayoutDelegate {
  _TipPlace(this.anchor);

  final Offset anchor;

  @override
  BoxConstraints getConstraintsForChild(BoxConstraints box) => box.loosen();

  @override
  Offset getPositionForChild(Size size, Size child) =>
      Offset((anchor.dx - child.width / 2).clamp(0.0, math.max(0.0, size.width - child.width)), anchor.dy - child.height - 8);

  @override
  bool shouldRelayout(_TipPlace old) => old.anchor != anchor;
}

class _ChartPainter extends CustomPainter {
  _ChartPainter(this.layout, this.colors, this.picked);

  final ChartLayout layout;
  final AppColors colors;

  /// 点着的那天：折线多一条竖线、圆点挪过去，柱子和格子变淡
  final DateTime? picked;

  Color _fill(DateTime day) => day == picked ? colors.primary.withValues(alpha: 0.6) : colors.primary;

  @override
  void paint(Canvas canvas, Size size) {
    final chart = layout.chart;
    if (chart.kind == ChartKind.month) return _paintCells(canvas);
    final days = [for (final MapEntry(key: day, :value) in chart.points.entries) (day.difference(chart.from).inDays, value)];
    final grid = Paint()..color = colors.border;
    for (final t in chart.ticks) {
      canvas.drawLine(Offset(layout.plot.left, layout.yOf(t)), Offset(size.width, layout.yOf(t)), grid);
    }
    if (chart.kind == ChartKind.bar) {
      for (final (i, value) in days) {
        final bar = layout.barOf(i, value);
        // 只有离 0 远的那一头是圆角
        const round = Radius.circular(4);
        canvas.drawRRect(
          value < 0
              ? RRect.fromRectAndCorners(bar, bottomLeft: round, bottomRight: round)
              : RRect.fromRectAndCorners(bar, topLeft: round, topRight: round),
          Paint()..color = _fill(chart.dayAt(i)),
        );
      }
      return;
    }
    if (days.isEmpty) return;
    final points = [for (final (i, value) in days) layout.pointOf(i, value)];
    final dot = picked == null ? points.last : layout.anchorOf(picked!);
    if (picked != null) {
      canvas.drawLine(Offset(dot.dx, layout.plot.top), Offset(dot.dx, layout.plot.bottom), Paint()..color = colors.textWeak);
    }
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
    canvas.drawCircle(dot, ChartLayout.dotRadius, Paint()..color = colors.primary);
  }

  void _paintCells(Canvas canvas) {
    final chart = layout.chart;
    for (var i = 0; i < layout.cells; i++) {
      final cell = layout.cellOf(i);
      final box = RRect.fromRectAndRadius(cell, const Radius.circular(AppRadius.smValue));
      // 哪天算还没到看图上的最后一天，不看手机今天几号：聊天里的图过几天再看，还是当时的样子
      if (i >= chart.days) {
        canvas.drawRRect(box.deflate(0.5), Paint()..color = colors.border..style = PaintingStyle.stroke);
        continue;
      }
      final day = chart.dayAt(i);
      final done = chart.points[day] == 1;
      canvas.drawRRect(box, Paint()..color = done ? _fill(day) : colors.border);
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
  bool shouldRepaint(_ChartPainter old) =>
      old.layout.chart != layout.chart ||
      old.layout.size != layout.size ||
      old.layout.plot != layout.plot ||
      old.colors != colors ||
      old.picked != picked;
}
