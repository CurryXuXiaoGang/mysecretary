import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/pages/plugins/widgets/chart_layout.dart';
import 'package:mysecretary/pages/plugins/widgets/plugin_chart_view.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/chart_fixtures.dart';
import 'support/clipboard_mock.dart';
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

    testWidgets('宽 320、字放大一倍、刻度很长、31 根柱子：文字都在图里，头尾两个日期不叠，柱子分得开', (tester) async {
      final month = {...waterJson, 'from': '2026-11-25', 'ticks': [0, 50000, 100000], 'points': pointsFrom('2026-11-25', [for (var i = 0; i < 31; i++) 90000])};
      await pumpChart(tester, chartOf(month), width: 320, textScale: 2);
      final box = tester.getRect(plot);
      for (final text in ['0', '50000', '100000', '11-25', '12-25']) {
        final at = tester.getRect(find.text(text));
        expect(at.left >= box.left - 0.01 && at.right <= box.right + 0.01 && at.bottom <= box.bottom + 0.01, isTrue, reason: '$text 在 $at，图在 $box');
      }
      expect(tester.getRect(find.text('11-25')).right, lessThan(tester.getRect(find.text('12-25')).left));
      final bars = <Rect>[];
      expect(painted(tester), paints..everything((method, args) {
        if (method == #drawRRect) bars.add((args[0] as RRect).outerRect);
        return true;
      }));
      expect(bars, hasLength(31));
      expect([for (var i = 1; i < 31; i++) bars[i].left - bars[i - 1].right], everyElement(greaterThan(1)));
    });
  });

  group('点一天看那天的数', () {
    final tip = find.byKey(const ValueKey('chart-tip'));
    String said(WidgetTester tester) => tester.widgetList<Text>(find.descendant(of: tip, matching: find.byType(Text))).map((t) => t.textSpan?.toPlainText() ?? t.data).join();

    /// 那一天在屏幕上的位置
    Offset at(WidgetTester tester, Map<String, dynamic> json, String day, {double dy = 60}) {
      final chart = chartOf(json);
      final index = DateTime.parse('${day}T00:00:00Z').difference(chart.from).inDays;
      final layout = ChartLayout(chart, tester.getSize(plot).width, const ChartLabels(left: 24, bottom: 20, top: 20));
      final x = switch (chart.kind) {
        ChartKind.line => layout.pointOf(index, chart.ticks.first).dx,
        ChartKind.bar => layout.barOf(index, 0).center.dx,
        ChartKind.month => layout.cellOf(index).center.dx,
      };
      return tester.getTopLeft(plot) + Offset(x, chart.kind == ChartKind.month ? layout.cellOf(index).center.dy : dy);
    }

    testWidgets('Scenario 点一天看那天的数：体重折线点 12 月 8 日；再点一次收起', (tester) async {
      await pumpChart(tester, chartOf(weightJson));
      expect(tip, findsNothing);
      await tester.tapAt(at(tester, weightJson, '2026-12-08'));
      await tester.pump();
      expect(said(tester), '63.5 公斤  12-08');
      bool upright(Symbol method, List<dynamic> args) => method == #drawLine && (args[0] as Offset).dx == (args[1] as Offset).dx;
      expect(painted(tester), paints..something(upright), reason: '多一条竖线');
      final picked = ChartLayout(chartOf(weightJson), tester.getSize(plot).width, const ChartLabels(left: 24, bottom: 20, top: 20)).pointOf(12, 63.5);
      expect(tester.getRect(tip).bottom, lessThan(tester.getTopLeft(plot).dy + picked.dy - ChartLayout.dotRadius), reason: '提示在那个点上面，不压着它');
      bool onPicked(Symbol method, List<dynamic> args) => method == #drawCircle && ((args[0] as Offset).dx - picked.dx).abs() < 5;
      expect(painted(tester), paints..something(onPicked), reason: '圆点挪到那一天');
      await tester.tapAt(at(tester, weightJson, '2026-12-08'));
      await tester.pump();
      expect(tip, findsNothing);
    });

    test('柱子：一天的竖带从左到右都算那一天，点到图边上算头尾那天', () {
      final bars = ChartLayout(chartOf(waterJson), 358, const ChartLabels(left: 24, bottom: 20, top: 20));
      final band = bars.plot.width / 14;
      String dayAt(double x) => bars.dayAt(Offset(x, 60))!.toIso8601String().substring(5, 10);
      expect([dayAt(24 + band * 4.05), dayAt(24 + band * 4.95)], ['12-16', '12-16']);
      expect([dayAt(0), dayAt(358)], ['12-12', '12-25']);
    });

    testWidgets('折线上没记的那天：显示离它最近、有数的那天', (tester) async {
      await pumpChart(tester, chartOf(weightJson));
      await tester.tapAt(at(tester, weightJson, '2026-12-25'));
      await tester.pump();
      expect(said(tester), '62.4 公斤  12-24');
    });

    testWidgets('Scenario 点没记的那天：柱子图上空着的 12 月 20 日写没记', (tester) async {
      await pumpChart(tester, chartOf(waterJson));
      await tester.tapAt(at(tester, waterJson, '2026-12-20'));
      await tester.pump();
      expect(said(tester), '没记  12-20');
      await tester.tapAt(at(tester, waterJson, '2026-12-16'));
      await tester.pump();
      expect(said(tester), '8 杯  12-16');
      final bars = ChartLayout(chartOf(waterJson), tester.getSize(plot).width, const ChartLabels(left: 24, bottom: 20, top: 20));
      expect(tester.getRect(tip).bottom, lessThan(tester.getTopLeft(plot).dy + bars.barOf(4, 8).top), reason: '提示在柱子上面，不压着它');
      final faded = <double>[];
      expect(painted(tester), paints..everything((method, args) {
        if (method == #drawRRect && (args[1] as Paint).color.a < 1) faded.add((args[0] as RRect).center.dx);
        return true;
      }));
      expect(faded, [closeTo(bars.barOf(4, 8).center.dx, bars.plot.width / 14 / 2)], reason: '只有选中的那根变淡');
    });

    testWidgets('格子：做了、没做、没记分得清；还没到的日子点了没反应', (tester) async {
      await pumpChart(tester, chartOf(checkinJson));
      for (final (day, words) in [('2026-12-24', '做了'), ('2026-12-23', '没做'), ('2026-12-20', '没记')]) {
        await tester.tapAt(at(tester, checkinJson, day));
        await tester.pump();
        expect(said(tester), '$words  ${day.substring(5)}');
      }
      await tester.tapAt(at(tester, checkinJson, '2026-12-26'));
      await tester.pump();
      expect(said(tester), '没记  12-20', reason: '还是刚才点的那天');
    });

    testWidgets('Scenario 卡片里的图过几天再看：哪天算没到看图的最后一天，不看手机今天几号', (tester) async {
      final old = {...checkinJson, 'from': '2020-11-23', 'to': '2020-12-25', 'points': [{'day': '2020-12-24', 'value': 1}]};
      await pumpChart(tester, chartOf(old));
      await tester.tapAt(at(tester, old, '2020-12-26'));
      await tester.pump();
      expect(tip, findsNothing);
    });

    testWidgets('按住横着滑，一天一天跟着变；松手后还留着', (tester) async {
      await pumpChart(tester, chartOf(waterJson));
      final finger = await tester.startGesture(at(tester, waterJson, '2026-12-14'));
      await finger.moveTo(at(tester, waterJson, '2026-12-16'));
      await tester.pump();
      expect(said(tester), '8 杯  12-16');
      await finger.moveTo(at(tester, waterJson, '2026-12-24'));
      await finger.up();
      await tester.pump();
      expect(said(tester), '8 杯  12-24');
    });

    for (final (name, json, day) in [('折线', weightJson, '2026-12-08'), ('柱子', waterJson, '2026-12-16'), ('格子', checkinJson, '2026-12-09')]) {
      testWidgets('$name：手指在图上竖着滑，照样能滚动页面', (tester) async {
        await pumpChart(tester, chartOf(json));
        tester.view.physicalSize = const Size(390, 200);
        await tester.pump();
        await tester.dragFrom(at(tester, json, day), const Offset(0, -60));
        await tester.pump();
        expect(tester.state<ScrollableState>(find.byType(Scrollable)).position.pixels, greaterThan(20));
        expect(tip, findsNothing);
      });
    }

    testWidgets('同一页有两张图：点第二张，第一张的提示就收起', (tester) async {
      await tester.pumpWidget(testMaterialApp(
        theme: AppTheme.light,
        home: Scaffold(body: ListView(children: [PluginChartView(chart: chartOf(weightJson)), PluginChartView(chart: chartOf(waterJson))])),
      ));
      await tester.tapAt(tester.getCenter(plot.first));
      await tester.pump();
      expect(find.descendant(of: plot.first, matching: tip), findsOneWidget);
      await tester.tapAt(tester.getCenter(plot.last));
      await tester.pump();
      expect(tip, findsOneWidget);
      expect(find.descendant(of: plot.last, matching: tip), findsOneWidget);
    });

    for (final (name, json, first, last) in [
      ('折线', weightJson, '2026-11-26', '2026-12-24'), ('柱子', waterJson, '2026-12-12', '2026-12-25'), ('格子', checkinJson, '2026-11-23', '2026-11-29'),
    ]) {
      testWidgets('$name：点最左、最右那天，提示都不出图的边；字放大一倍也一样', (tester) async {
        for (final textScale in [1.0, 2.0]) {
          await pumpChart(tester, chartOf(json), width: 320, textScale: textScale);
          for (final day in [first, last]) {
            await tester.tapAt(at(tester, json, day));
            await tester.pump();
            final (box, inside) = (tester.getRect(plot), tester.getRect(tip));
            expect(inside.left, greaterThanOrEqualTo(box.left - 0.01), reason: '$day，字放大 $textScale 倍');
            expect(inside.right, lessThanOrEqualTo(box.right + 0.01), reason: '$day，字放大 $textScale 倍');
          }
        }
      });
    }

    testWidgets('选了一天、换成深色，图都会重画', (tester) async {
      CustomPainter painter() => tester.widget<CustomPaint>(find.descendant(of: plot, matching: find.byType(CustomPaint)).first).painter!;
      final chart = chartOf(waterJson);
      await pumpChart(tester, chart);
      final before = painter();
      await tester.tapAt(at(tester, waterJson, '2026-12-16'));
      await tester.pump();
      final picked = painter();
      expect(picked.shouldRepaint(before), isTrue);
      await pumpChart(tester, chart, theme: AppTheme.dark);
      await tester.pumpAndSettle();
      expect(painter().shouldRepaint(picked), isTrue);
    });

    testWidgets('点图外面，提示就收起', (tester) async {
      await pumpChart(tester, chartOf(waterJson));
      await tester.tapAt(at(tester, waterJson, '2026-12-16'));
      await tester.pump();
      expect(tip, findsOneWidget);
      await tester.tapAt(const Offset(200, 700));
      await tester.pump();
      expect(tip, findsNothing);
    });

    testWidgets('换了一张图，提示就收起', (tester) async {
      await pumpChart(tester, chartOf(waterJson));
      await tester.tapAt(at(tester, waterJson, '2026-12-16'));
      await tester.pump();
      expect(tip, findsOneWidget);
      await pumpChart(tester, chartOf({...waterJson, 'to': '2026-12-26'}));
      expect(tip, findsNothing);
    });
  });

  group('复制和读屏', () {
    testWidgets('Scenario 长按图复制：图上面的文字，各占一行', (tester) async {
      final clipboard = mockClipboard();
      await pumpChart(tester, chartOf(weightJson));
      await tester.longPress(plot);
      await tester.pumpAndSettle();
      await tester.tap(find.text('复制'));
      await tester.pumpAndSettle();
      expect(clipboard.text, '62.4 公斤\n12-24，比 11-26 少了 1.6 公斤');
      await tester.pump(const Duration(seconds: 2));
    });

    testWidgets('读屏念得到图上面的文字和每天的数，不念刻度', (tester) async {
      await pumpChart(tester, chartOf({...checkinJson, 'title': '完成'}));
      expect(tester.getSemantics(find.byType(PluginChartView)).getSemanticsData().hasAction(SemanticsAction.longPress), isTrue, reason: '读屏时也能长按复制');
      final label = tester.getSemantics(find.byType(PluginChartView)).label;
      expect(label, startsWith('完成\n1 天连续\n最近 5 周做了 24 天\n11-23 做了'));
      expect(label, contains('12-23 没做'));
      await pumpChart(tester, chartOf(weightJson));
      final line = tester.getSemantics(find.byType(PluginChartView)).label;
      expect(line, contains('12-08 63.5 公斤'));
      expect(line, isNot(contains('65')));
    });

    testWidgets('英文界面', (tester) async {
      await pumpChart(tester, chartOf(checkinJson), locale: testEn);
      await tester.tapAt(tester.getTopLeft(plot) + const Offset(20, 40));
      await tester.pump();
      expect(find.text('Done  11-23', findRichText: true), findsOneWidget);
    });
  });
}
