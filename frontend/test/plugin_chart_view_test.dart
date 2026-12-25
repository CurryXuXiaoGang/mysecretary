import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/pages/plugins/widgets/chart_layout.dart';
import 'package:mysecretary/pages/plugins/widgets/plugin_chart_view.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/chart_fixtures.dart';
import 'support/l10n_host.dart';

Future<void> pumpChart(WidgetTester tester, ChartBlock chart, {ThemeData? theme, double width = 390, double textScale = 1, Locale locale = testZh}) async {
  tester.view.physicalSize = Size(width, 800);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(testMaterialApp(
    theme: theme ?? AppTheme.light,
    locale: locale,
    home: MediaQuery.withClampedTextScaling(
      minScaleFactor: textScale,
      maxScaleFactor: textScale,
      child: Scaffold(body: SingleChildScrollView(child: Padding(padding: const EdgeInsets.all(16), child: PluginChartView(chart: chart)))),
    ),
  ));
}

final plot = find.byKey(const ValueKey('chart-plot'));

/// 图里真的画了什么
RenderObject painted(WidgetTester tester) => tester.renderObject(find.descendant(of: plot, matching: find.byType(CustomPaint)).first);

void main() {
  group('排在哪里', () {
    const labels = ChartLabels(left: 24, bottom: 20, top: 20);
    ChartLayout layoutOf(Map<String, dynamic> json, [double width = 358]) => ChartLayout(chartOf(json), width, labels);

    test('折线：第一天在最左，最后一天在最右，刻度最高的在上、最低的在下，都不贴边', () {
      final line = layoutOf(weightJson);
      final days = chartOf(weightJson).points;
      final first = line.pointOf(0, days.values.first);
      expect(first.dx, line.plot.left);
      expect(line.pointOf(29, 62).dx, line.plot.right);
      expect(line.pointOf(0, 65).dy, line.plot.top);
      expect(line.pointOf(0, 62).dy, line.plot.bottom);
      expect(line.plot.left, 24);
      expect(358 - line.plot.right, greaterThanOrEqualTo(ChartLayout.dotRadius));
      expect(line.plot.top, greaterThanOrEqualTo(ChartLayout.dotRadius), reason: '最高的那个点也画得全');
      expect(line.size.height, ChartLayout.plotHeight + 20);
    });

    test('柱子：从 0 长出来，正的往上、负的往下；再宽也不超过 24', () {
      final bars = layoutOf({...waterJson, 'ticks': [-5, 0, 5, 10]});
      final zero = bars.barOf(0, 0).top;
      expect(bars.barOf(0, 6).bottom, zero);
      expect(bars.barOf(0, 6).top, lessThan(zero));
      expect(bars.barOf(1, -3).top, zero);
      expect(bars.barOf(1, -3).bottom, greaterThan(zero));
      expect(layoutOf(waterJson, 900).barOf(0, 6).width, closeTo(24, 0.01));
      expect(bars.barOf(13, 6).right, lessThanOrEqualTo(bars.plot.right));
      expect(bars.barOf(0, 6).left - bars.plot.left, closeTo(bars.plot.right - bars.barOf(13, 6).right, 0.01), reason: '每根都在自己那一格中间');
    });

    test('格子：一行一周，从那一周的周一排起；窄屏跟着变小，不超过 40', () {
      final grid = layoutOf(checkinJson);
      expect(grid.rows, 5);
      expect(grid.cellOf(0).topLeft, const Offset(0, 20));
      expect(grid.cellOf(7).topLeft, Offset(0, 20 + grid.cellOf(0).height + ChartLayout.cellGap));
      expect(layoutOf(checkinJson, 600).cellOf(0).width, 40);
      final narrow = layoutOf(checkinJson, 200);
      expect(narrow.cellOf(6).right, closeTo(200, 0.01));
      expect(narrow.size.height, closeTo(narrow.cellOf(34).bottom, 0.01));
    });

    test('格子：起始日不是周一也按星期几排，前面空着', () {
      final grid = layoutOf({...checkinJson, 'from': '2026-11-25'});
      expect(grid.cellOf(0).left, closeTo(2 * (grid.cellOf(0).width + ChartLayout.cellGap), 0.01));
      expect(grid.rows, 5);
    });
  });

  group('画出来', () {
    testWidgets('大字、小字、说明，和第一天、最后一天；只有一张图时没有名字', (tester) async {
      await pumpChart(tester, chartOf(weightJson));
      expect(find.text('62.4', findRichText: true), findsNothing, reason: '大字和小字在同一行文字里');
      expect(find.text('62.4 公斤', findRichText: true), findsOneWidget);
      expect(find.text('12-24，比 11-26 少了 1.6 公斤'), findsOneWidget);
      expect(find.text('11-26'), findsOneWidget);
      expect(find.text('12-25'), findsOneWidget);
      for (final tick in ['62', '63', '64', '65']) {
        expect(find.text(tick), findsOneWidget);
      }
      await pumpChart(tester, chartOf({...weightJson, 'title': '体重', 'note': null}));
      expect(find.text('体重'), findsOneWidget);
    });

    for (final (name, theme, colors) in [('浅色', AppTheme.light, AppColors.light), ('深色', AppTheme.dark, AppColors.dark)]) {
      testWidgets('Scenario 深色下也看得清（$name）：线、柱子、格子和文字都用这一套颜色', (tester) async {
        await pumpChart(tester, chartOf(weightJson), theme: theme);
        expect(
          painted(tester),
          paints
            ..line(color: colors.border)
            ..path(color: colors.primary, strokeWidth: 2, style: PaintingStyle.stroke)
            ..circle(color: colors.primary, radius: ChartLayout.dotRadius),
        );
        expect(tester.widget<Text>(find.text('63')).style!.color, colors.textWeak);
        expect(tester.widget<Text>(find.text('12-24，比 11-26 少了 1.6 公斤')).style!.color, colors.textSecondary);

        await pumpChart(tester, chartOf(waterJson), theme: theme);
        expect(painted(tester), paints..line(color: colors.border)..rrect(color: colors.primary));
        expect(painted(tester), paintsExactlyCountTimes(#drawRRect, 12), reason: '没记的两天空着');

        await pumpChart(tester, chartOf(checkinJson), theme: theme);
        expect(
          painted(tester),
          paints
            ..rrect(color: colors.primary, style: PaintingStyle.fill)
            ..path(color: colors.onPrimary, style: PaintingStyle.stroke)
            ..something((method, args) => method == #drawRRect && (args[1] as Paint).color.toARGB32() == colors.border.toARGB32()),
        );
      });
    }

    testWidgets('格子：上面写星期，做了的打勾，其余的写几号；这周还没到的两天也写几号', (tester) async {
      await pumpChart(tester, chartOf(checkinJson));
      for (final day in ['一', '二', '三', '四', '五', '六', '日']) {
        expect(find.text(day), findsOneWidget);
      }
      final lefts = [for (final day in ['一', '二', '三', '四', '五', '六', '日']) tester.getRect(find.text(day)).left];
      expect(lefts, [...lefts]..sort(), reason: '从周一排到周日');
      expect(painted(tester), paintsExactlyCountTimes(#drawPath, 24), reason: '24 天打勾');
      for (final n in ['23', '25', '26', '27']) {
        expect(find.text(n), findsWidgets, reason: '$n 号');
      }
      expect(find.text('24'), findsNothing, reason: '24 号做了，是勾');
      await pumpChart(tester, chartOf(checkinJson), locale: testEn);
      expect(find.text('M'), findsOneWidget);
    });

    testWidgets('柱子离 0 远的那一头是圆角：正的在上面，负的在下面', (tester) async {
      await pumpChart(tester, chartOf({...waterJson, 'ticks': [-5, 0, 5], 'points': [{'day': '2026-12-12', 'value': 3}, {'day': '2026-12-13', 'value': -3}]}));
      bool rounded(List<dynamic> args, {required bool top}) {
        final bar = args[0] as RRect;
        return (bar.tlRadiusY > 0) == top && (bar.blRadiusY > 0) == !top;
      }
      expect(
        painted(tester),
        paints
          ..something((method, args) => method == #drawRRect && rounded(args, top: true))
          ..something((method, args) => method == #drawRRect && rounded(args, top: false)),
      );
    });

    testWidgets('格子：还没到的日子只有边框；哪天算没到看图的最后一天，不看手机今天几号', (tester) async {
      // 这张图在很久以前：照手机的今天算，就没有还没到的日子了
      await pumpChart(tester, chartOf({...checkinJson, 'from': '2020-11-23', 'to': '2020-12-25', 'points': []}));
      var filled = 0, outlined = 0;
      expect(painted(tester), paints..everything((method, args) {
        if (method == #drawRRect) (args[1] as Paint).style == PaintingStyle.fill ? filled++ : outlined++;
        return true;
      }));
      expect((filled, outlined), (33, 2));
    });

    testWidgets('只有一天有数：画一个点，不画线', (tester) async {
      await pumpChart(tester, chartOf({...weightJson, 'ticks': [61, 62, 63, 64], 'points': [{'day': '2026-12-25', 'value': 62.5}]}));
      expect(painted(tester), paints..circle(radius: ChartLayout.dotRadius));
      expect(painted(tester), paintsExactlyCountTimes(#drawPath, 0));
    });

    testWidgets('最长的刻度也放得下：左边留的宽度跟着它走', (tester) async {
      await pumpChart(tester, chartOf({...waterJson, 'ticks': [0, 50000, 100000]}));
      final label = tester.getRect(find.text('100000'));
      expect(label.left, greaterThanOrEqualTo(tester.getRect(plot).left - 0.01));
      expect(find.text('100000').evaluate().single.size!.height, lessThan(20), reason: '没有折行');
    });

    for (final (name, json) in [('折线', weightJson), ('柱子', waterJson), ('格子', checkinJson)]) {
      testWidgets('$name：宽 320、字放大一倍也不溢出', (tester) async {
        await pumpChart(tester, chartOf({...json, 'title': '体重'}), width: 320, textScale: 2);
        expect(tester.takeException(), isNull);
        expect(tester.getSize(find.byType(PluginChartView)).width, 288);
      });
    }
  });
}
