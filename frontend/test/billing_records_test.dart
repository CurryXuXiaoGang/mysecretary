import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/models/order_record.dart';
import 'package:mysecretary/pages/billing/billing_page.dart';
import 'package:mysecretary/pages/billing/refund_rules.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/services/alipay_payment.dart';
import 'support/billing_fakes.dart';
import 'support/english_render.dart';
import 'support/l10n_host.dart';

OrderRecord record(String id, {String name = '标准包', int cents = 1000, int points = 1200, RecordStatus status = RecordStatus.paid, bool refundable = true, RefundBlock? reason, String paidAt = '2026-12-02T02:15:00.000Z'}) =>
    OrderRecord(
      orderId: id,
      packageName: name,
      amountCents: cents,
      points: points,
      paidAt: DateTime.parse(paidAt),
      status: status,
      refundable: refundable,
      reason: reason,
      refundDeadline: DateTime.parse('2027-02-02T02:15:00.000Z'),
    );

void main() {
  late FakeBillingApi api;
  late FakeAlipayLauncher launcher;

  setUp(() {
    api = FakeBillingApi();
    launcher = FakeAlipayLauncher();
  });

  Future<void> openPage(WidgetTester tester, {Locale locale = testZh}) async {
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 2;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        billingApiProvider.overrideWithValue(api),
        alipayLauncherProvider.overrideWithValue(launcher),
        alipayPaymentFlowProvider.overrideWith((ref) => AlipayPaymentFlow(api: api, launcher: launcher, maxPolls: 3, delay: noDelay)),
        paymentSupportedProvider.overrideWithValue(true),
      ],
      child: testMaterialApp(home: const BillingPage(), locale: locale),
    ));
    for (var i = 0; i < 6; i++) {
      await tester.pump();
    }
  }

  Future<void> settle(WidgetTester tester) async {
    for (var i = 0; i < 8; i++) {
      await tester.pump();
    }
  }

  group('充值记录列表', () {
    testWidgets('显示服务端返回的记录：套餐名、金额、点数、状态', (tester) async {
      api.orders = [
        record('3', name: '标准包', cents: 1000, points: 1200),
        record('2', name: '入门包', cents: 100, points: 100, status: RecordStatus.refunding, refundable: false, reason: RefundBlock.refunding),
        record('1', name: '入门包', cents: 100, points: 100, status: RecordStatus.refunded, refundable: false, reason: RefundBlock.refunded),
      ];
      await openPage(tester);

      expect(find.byKey(const Key('record-3')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('record-3')), matching: find.text('标准包')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('record-3')), matching: find.textContaining('¥10.00')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('record-3')), matching: find.textContaining('1200 点')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('record-3')), matching: find.text('已付款')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('record-2')), matching: find.text('退款中')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('record-1')), matching: find.text('已退款')), findsOneWidget);
    });

    testWidgets('已退款的记录也显示，并且没有退款按钮', (tester) async {
      api.orders = [record('1', status: RecordStatus.refunded, refundable: false, reason: RefundBlock.refunded)];
      await openPage(tester);

      expect(find.byKey(const Key('record-1')), findsOneWidget);
      expect(find.byKey(const Key('refund-1')), findsNothing);
    });

    testWidgets('没有记录时说明还没有充值记录', (tester) async {
      api.orders = [];
      await openPage(tester);
      expect(find.text('还没有充值记录'), findsOneWidget);
    });

    testWidgets('加载失败时提示并可以重试', (tester) async {
      api.ordersError = Exception('network');
      await openPage(tester);
      expect(find.text('充值记录加载失败，点击重试'), findsOneWidget);

      api.ordersError = null;
      api.orders = [record('3')];
      await tester.tap(find.text('充值记录加载失败，点击重试'));
      await settle(tester);

      expect(find.byKey(const Key('record-3')), findsOneWidget);
    });

    testWidgets('可退款的记录有「申请退款」按钮；不能退的显示原因，没有按钮', (tester) async {
      api.orders = [
        record('3'),
        record('2', refundable: false, reason: RefundBlock.used),
        record('1', refundable: false, reason: RefundBlock.expired),
      ];
      await openPage(tester);

      expect(find.byKey(const Key('refund-3')), findsOneWidget);
      expect(find.byKey(const Key('refund-2')), findsNothing);
      expect(find.byKey(const Key('refund-1')), findsNothing);
      expect(find.descendant(of: find.byKey(const Key('record-2')), matching: find.text('点数已被使用，不能退款')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('record-1')), matching: find.text('已超过两个月，不能退款')), findsOneWidget);
    });
  });

  group('申请退款', () {
    Future<void> tapRefund(WidgetTester tester, String id) async {
      await tester.ensureVisible(find.byKey(Key('refund-$id')));
      await tester.tap(find.byKey(Key('refund-$id')));
      await tester.pumpAndSettle();
    }

    testWidgets('点「申请退款」先弹确认框：写明金额、扣回的点数、退回原支付宝账户和退款规则；确认前不发请求', (tester) async {
      api.orders = [record('3', cents: 1000, points: 1200)];
      await openPage(tester);

      await tapRefund(tester, '3');

      expect(find.byKey(const Key('refund-dialog')), findsOneWidget);
      final dialog = find.byKey(const Key('refund-dialog'));
      expect(find.descendant(of: dialog, matching: find.textContaining('¥10.00')), findsWidgets);
      expect(find.descendant(of: dialog, matching: find.textContaining('1200 点')), findsWidgets);
      expect(find.descendant(of: dialog, matching: find.textContaining('原支付宝账户')), findsWidgets);
      for (final rule in refundRules(zhL10n)) {
        expect(find.descendant(of: dialog, matching: find.text(rule)), findsOneWidget, reason: rule);
      }
      expect(api.refundCalls, isEmpty);
    });

    testWidgets('在确认框里点「取消」：不发任何请求，记录不变', (tester) async {
      api.orders = [record('3')];
      await openPage(tester);
      await tapRefund(tester, '3');

      await tester.tap(find.byKey(const Key('refund-cancel')));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('refund-dialog')), findsNothing);
      expect(api.refundCalls, isEmpty);
      expect(find.byKey(const Key('refund-3')), findsOneWidget);
    });

    testWidgets('确认退款成功：发一次请求，提示金额将退回支付宝，并刷新余额和记录', (tester) async {
      api.orders = [record('3', cents: 1000, points: 1200)];
      api.refundResult = const RefundResult(status: 'refunded', amountCents: 1000, points: 1200);
      await openPage(tester);
      final balanceBefore = api.balanceCalls;
      final ordersBefore = api.ordersCalls;
      await tapRefund(tester, '3');
      // 服务端退款之后列表里这笔变成已退款
      api.onRefund = () => api.orders = [record('3', status: RecordStatus.refunded, refundable: false, reason: RefundBlock.refunded)];

      await tester.tap(find.byKey(const Key('refund-confirm')));
      await settle(tester);

      expect(api.refundCalls, ['3']);
      expect(find.text('退款成功：¥10.00 将退回你的支付宝账户'), findsOneWidget);
      expect(api.balanceCalls, greaterThan(balanceBefore));
      expect(api.ordersCalls, greaterThan(ordersBefore));
      expect(find.byKey(const Key('refund-3')), findsNothing);
      expect(find.descendant(of: find.byKey(const Key('record-3')), matching: find.text('已退款')), findsOneWidget);
    });

    testWidgets('服务端说还在处理（退款中）：提示正在处理', (tester) async {
      api.orders = [record('3')];
      api.refundResult = const RefundResult(status: 'refunding', amountCents: 1000, points: 1200);
      await openPage(tester);
      await tapRefund(tester, '3');

      await tester.tap(find.byKey(const Key('refund-confirm')));
      await settle(tester);

      expect(find.textContaining('退款正在处理'), findsOneWidget);
    });

    testWidgets('退款被拒绝：提示服务端给的原因，并刷新记录（比如这笔其实已经被用掉了）', (tester) async {
      api.orders = [record('3')];
      api.refundError = apiError(409, {'message': '这笔订单的点数已经被使用，不能退款', 'reason': 'used'});
      await openPage(tester);
      await tapRefund(tester, '3');
      final ordersBefore = api.ordersCalls;
      api.onRefund = () => api.orders = [record('3', refundable: false, reason: RefundBlock.used)];

      await tester.tap(find.byKey(const Key('refund-confirm')));
      await settle(tester);

      expect(find.text('这笔订单的点数已经被使用，不能退款'), findsWidgets);
      expect(api.ordersCalls, greaterThan(ordersBefore));
      expect(find.byKey(const Key('refund-3')), findsNothing);
    });

    testWidgets('网络出错：提示稍后重试，记录保持原样', (tester) async {
      api.orders = [record('3')];
      api.refundError = Exception('network');
      await openPage(tester);
      await tapRefund(tester, '3');

      await tester.tap(find.byKey(const Key('refund-confirm')));
      await settle(tester);

      expect(find.textContaining('退款失败'), findsOneWidget);
      expect(find.byKey(const Key('refund-3')), findsOneWidget);
    });

    testWidgets('请求进行中不能重复提交：其他退款按钮暂时点不了，只发一次请求', (tester) async {
      api.orders = [record('3'), record('2', name: '入门包', cents: 100, points: 100)];
      api.refundGate = Completer<void>();
      await openPage(tester);
      await tapRefund(tester, '3');

      await tester.tap(find.byKey(const Key('refund-confirm')));
      await tester.pump();
      await tester.pump();

      final other = tester.widget<TextButton>(find.byKey(const Key('refund-2')));
      expect(other.onPressed, isNull);
      expect(api.refundCalls, ['3']);

      api.refundGate!.complete();
      await settle(tester);
      expect(api.refundCalls, ['3']);
    });
  });

  group('公示的退款规则', () {
    testWidgets('计费说明里公示退款规则，文字和确认框里的一致', (tester) async {
      api.orders = [];
      await openPage(tester);

      for (final rule in refundRules(zhL10n)) {
        expect(find.text(rule), findsOneWidget, reason: rule);
      }
    });

    testWidgets('规则里包含：两个月、一点没用、赠送不可退、先用赠送再按时间先后', (tester) async {
      final all = refundRules(zhL10n).join('\n');
      for (final part in ['两个月', '一点都没用过', '赠送', '先使用赠送的', '由早到晚']) {
        expect(all, contains(part));
      }
    });
  });

  testWidgets('付款成功之后刷新充值记录', (tester) async {
    api.orders = [];
    api.creditOnPaid = 1200;
    api.statusQueue.add(FakeBillingApi.paid('7', 1200));
    await openPage(tester);
    final before = api.ordersCalls;

    await tester.tap(find.byKey(const Key('pay-button')));
    await settle(tester);

    expect(api.ordersCalls, greaterThan(before));
  });

  testWidgets('英文界面下记录列表没有汉字', (tester) async {
    AppLanguage.current = 'en';
    addTearDown(() => AppLanguage.current = 'zh');
    api.orders = [record('3')];
    await openPage(tester, locale: testEn);
    // 套餐名来自服务端（FakeBillingApi），服务端可能返回中文，不算界面文案
    expectNoCjk(tester, allow: {'标准包', '入门包', '高级包', '专业包'});
  });
}
