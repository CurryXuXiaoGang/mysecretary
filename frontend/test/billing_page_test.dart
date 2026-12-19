import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/models/credit_balance.dart';
import 'package:mysecretary/models/credit_package.dart';
import 'package:mysecretary/pages/billing/billing_page.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/services/alipay_payment.dart';
import 'support/billing_fakes.dart';
import 'support/english_render.dart';
import 'support/l10n_host.dart';

void main() {
  late FakeBillingApi api;
  late FakeAlipayLauncher launcher;

  setUp(() {
    api = FakeBillingApi()..creditOnPaid = 1200;
    launcher = FakeAlipayLauncher();
  });

  Future<void> openPage(WidgetTester tester, {bool supported = true, Locale locale = testZh}) async {
    tester.view.physicalSize = const Size(800, 2400);
    tester.view.devicePixelRatio = 2;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        billingApiProvider.overrideWithValue(api),
        alipayLauncherProvider.overrideWithValue(launcher),
        alipayPaymentFlowProvider.overrideWith((ref) => AlipayPaymentFlow(api: api, launcher: launcher, maxPolls: 3, delay: noDelay)),
        paymentSupportedProvider.overrideWithValue(supported),
      ],
      child: testMaterialApp(home: const BillingPage(), locale: locale),
    ));
    await tester.pump();
    await tester.pump();
  }

  // 流程由假对象驱动，只有微任务没有计时器，多 pump 几次就能走完
  Future<void> settle(WidgetTester tester, [int times = 6]) async {
    for (var i = 0; i < times; i++) {
      await tester.pump();
    }
  }

  Future<void> select(WidgetTester tester, String name) async {
    await tester.tap(find.text(name));
    await tester.pump();
  }

  Future<void> pay(WidgetTester tester) async {
    await tester.tap(find.byKey(const Key('pay-button')));
    await settle(tester);
  }

  Future<void> buy(WidgetTester tester, String name) async {
    await select(tester, name);
    await pay(tester);
  }

  String payButtonText(WidgetTester tester) {
    final text = find.descendant(of: find.byKey(const Key('pay-button')), matching: find.byType(Text));
    return tester.widget<Text>(text).data!;
  }

  group('package list', () {
    testWidgets('shows the packages the server returns, not a built-in list', (tester) async {
      api.packages = const [
        CreditPackage(code: 'a', name: '服务端套餐A', points: 123, priceCents: 700),
        CreditPackage(code: 'standard', name: '标准包', points: 777, priceCents: 300),
      ];
      await openPage(tester);

      expect(find.text('服务端套餐A'), findsOneWidget);
      expect(find.text('123 点'), findsOneWidget);
      expect(find.text('¥7'), findsOneWidget);
      expect(find.text('777 点'), findsOneWidget);
      expect(find.text('¥3'), findsOneWidget);
      expect(find.text('入门包'), findsNothing);
      expect(find.text('专业包'), findsNothing);
    });

    testWidgets('shows all four packages with their points and prices', (tester) async {
      await openPage(tester);
      for (final name in ['入门包', '标准包', '高级包', '专业包']) {
        expect(find.text(name), findsOneWidget);
      }
      expect(find.text('100 点'), findsOneWidget);
      expect(find.text('1200 点'), findsOneWidget);
      expect(find.text('3000 点'), findsOneWidget);
      expect(find.text('5000 点'), findsOneWidget);
      expect(find.text('¥1'), findsOneWidget);
      expect(find.text('¥10'), findsOneWidget);
      expect(find.text('¥25'), findsOneWidget);
      expect(find.text('¥40'), findsOneWidget);
      expect(find.text('50 点'), findsOneWidget, reason: 'the balance');
    });

    testWidgets('names Alipay as the payment method and on the pay button, and has no custom amount any more', (tester) async {
      await openPage(tester);
      expect(find.byKey(const Key('payment-method')), findsOneWidget);
      expect(find.text('支付方式：支付宝'), findsOneWidget);
      expect(payButtonText(tester), startsWith('支付宝支付'));
      expect(find.text('立即充值'), findsNothing);
      expect(find.text('自定义充值'), findsNothing);
      expect(find.byType(TextField), findsNothing);
    });

    testWidgets('offers a retry when the packages cannot be loaded, and cannot pay until they are', (tester) async {
      api.packagesError = Exception('offline');
      await openPage(tester);
      expect(find.byKey(const Key('retry-packages')), findsOneWidget);
      expect(find.text('标准包'), findsNothing);
      expect(tester.widget<ElevatedButton>(find.byKey(const Key('pay-button'))).onPressed, isNull);

      api.packagesError = null;
      await tester.tap(find.byKey(const Key('retry-packages')));
      await tester.pump();
      await tester.pump();
      expect(find.text('标准包'), findsOneWidget);
      expect(find.byKey(const Key('retry-packages')), findsNothing);
      expect(tester.widget<ElevatedButton>(find.byKey(const Key('pay-button'))).onPressed, isNotNull);
    });
  });

  group('choosing a package', () {
    testWidgets('starts with the standard package selected and shows what will be paid on the button', (tester) async {
      await openPage(tester);
      expect(payButtonText(tester), '支付宝支付  ¥10（1200 点）');
    });

    testWidgets('tapping another package only changes the selection: nothing is ordered or paid until the pay button', (tester) async {
      await openPage(tester);

      await select(tester, '高级包');

      expect(payButtonText(tester), '支付宝支付  ¥25（3000 点）');
      expect(api.createCalls, isEmpty);
      expect(launcher.payCalls, isEmpty);
      expect(launcher.installedChecks, 0);
    });

    testWidgets('pays for the package that is selected, with the server deciding the price', (tester) async {
      api.statusQueue.add(FakeBillingApi.paid('7', 3000));
      api.creditOnPaid = 3000;
      await openPage(tester);

      await buy(tester, '高级包');

      expect(api.createCalls, [{'packageCode': 'premium'}]);
      expect(find.text('充值成功，已获得 3000 点'), findsOneWidget);
    });
  });

  group('Android payment flow', () {
    testWidgets('successful payment: shows success with the points added and refreshes the balance', (tester) async {
      api.statusQueue.addAll([FakeBillingApi.pending('7'), FakeBillingApi.paid('7', 1200)]);
      await openPage(tester);
      expect(find.text('50 点'), findsOneWidget);

      await pay(tester);

      expect(api.createCalls, [{'packageCode': 'standard'}]);
      expect(launcher.payCalls, ['signed-order-string']);
      expect(find.text('充值成功，已获得 1200 点'), findsOneWidget);
      expect(find.text('1250 点'), findsOneWidget, reason: 'balance reloaded from the server');
      expect(find.byKey(const Key('payment-confirming')), findsNothing);
    });

    testWidgets('user cancels: tells them it was cancelled and never shows success', (tester) async {
      launcher.result = '6001';
      await openPage(tester);

      await pay(tester);

      expect(find.text('已取消支付'), findsOneWidget);
      expect(find.textContaining('充值成功'), findsNothing);
      expect(api.statusCalls, 0);
      expect(find.text('50 点'), findsOneWidget);
      expect(find.byKey(const Key('payment-confirming')), findsNothing);
    });

    testWidgets('result unknown: shows "confirming", asks the server, then succeeds when the server says paid', (tester) async {
      launcher.result = '8000';
      api.statusGate = Completer<void>();
      api.statusQueue.add(FakeBillingApi.paid('7', 1200));
      await openPage(tester);

      await pay(tester);
      expect(find.byKey(const Key('payment-confirming')), findsOneWidget);
      expect(find.text('正在确认支付结果…'), findsOneWidget);
      expect(find.textContaining('充值成功'), findsNothing);

      api.statusGate!.complete();
      await settle(tester);
      expect(find.byKey(const Key('payment-confirming')), findsNothing);
      expect(find.text('充值成功，已获得 1200 点'), findsOneWidget);
    });

    testWidgets('result unknown and the order stays pending: says points will arrive automatically, never success', (tester) async {
      launcher.result = null;
      await openPage(tester);

      await pay(tester);

      expect(api.statusCalls, 3, reason: 'bounded number of questions');
      expect(find.textContaining('点数会在确认后自动到账'), findsOneWidget);
      expect(find.textContaining('充值成功'), findsNothing);
      expect(find.byKey(const Key('payment-confirming')), findsNothing);
      expect(find.text('50 点'), findsOneWidget);
    });

    testWidgets('the Alipay app saying success is not enough: success is shown only after the server confirms', (tester) async {
      launcher.result = '9000'; // 服务端一直待支付
      await openPage(tester);
      await pay(tester);
      expect(find.textContaining('充值成功'), findsNothing);
      expect(find.text('50 点'), findsOneWidget);
    });

    testWidgets('Alipay not installed: tells the user, creates no order, grants nothing', (tester) async {
      launcher.installed = false;
      await openPage(tester);

      await pay(tester);

      expect(find.textContaining('没有检测到支付宝'), findsOneWidget);
      expect(api.createCalls, isEmpty);
      expect(launcher.payCalls, isEmpty);
      expect(find.text('50 点'), findsOneWidget);
    });

    testWidgets('a rejected order shows the server message and does not open Alipay', (tester) async {
      api.createError = apiError(400, {'message': '套餐已下架'});
      await openPage(tester);

      await pay(tester);

      expect(find.text('套餐已下架'), findsOneWidget);
      expect(launcher.payCalls, isEmpty);
    });

    testWidgets('only one payment can be started at a time: while one is being confirmed, neither the pay button nor the packages react', (tester) async {
      launcher.result = '8000';
      api.statusGate = Completer<void>();
      await openPage(tester);

      await pay(tester);
      expect(find.byKey(const Key('payment-confirming')), findsOneWidget);
      expect(tester.widget<ElevatedButton>(find.byKey(const Key('pay-button'))).onPressed, isNull);

      await tester.tap(find.text('高级包'), warnIfMissed: false);
      await tester.tap(find.byKey(const Key('pay-button')), warnIfMissed: false);
      await tester.pump();
      expect(api.createCalls, hasLength(1));

      api.statusGate!.complete();
      await settle(tester, 12);
    });
  });

  group('points that arrive late', () {
    CreditBalance withPoints(int points) => CreditBalance(balance: points, estimatedReplies: points ~/ 2);

    testWidgets('after "still confirming", the page keeps checking and tells the user when the points arrive', (tester) async {
      launcher.result = null; // 结果未知，服务端一直说待付
      await openPage(tester);
      await pay(tester);
      expect(find.textContaining('点数会在确认后自动到账'), findsOneWidget);
      expect(find.text('50 点'), findsOneWidget);

      api.balance = withPoints(1250); // 支付宝的通知晚到，点数入账
      await tester.pump(const Duration(seconds: 10));
      await settle(tester);

      expect(find.text('点数已到账，已获得 1200 点'), findsOneWidget);
      expect(find.text('1250 点'), findsOneWidget);
    });

    testWidgets('stops checking once the points have arrived', (tester) async {
      launcher.result = null;
      await openPage(tester);
      await pay(tester);
      api.balance = withPoints(1250);
      await tester.pump(const Duration(seconds: 10));
      await settle(tester);
      final callsAfterArrival = api.balanceCalls;

      for (var i = 0; i < 6; i++) {
        await tester.pump(const Duration(seconds: 10));
      }

      expect(api.balanceCalls, callsAfterArrival);
    });

    testWidgets('gives up after 10 minutes without extra points', (tester) async {
      launcher.result = null;
      await openPage(tester);
      await pay(tester);
      final callsAtStart = api.balanceCalls;

      for (var i = 0; i < 70; i++) {
        await tester.pump(const Duration(seconds: 10));
      }

      expect(api.balanceCalls - callsAtStart, 60, reason: 'one check every 10 seconds for 10 minutes, then it stops');
      expect(find.textContaining('点数已到账'), findsNothing);
    });

    testWidgets('does not watch after a normal success or a cancel', (tester) async {
      launcher.result = '6001';
      await openPage(tester);
      await pay(tester);
      final calls = api.balanceCalls;
      for (var i = 0; i < 3; i++) {
        await tester.pump(const Duration(seconds: 10));
      }
      expect(api.balanceCalls, calls);
    });

    testWidgets('coming back to the app (for example from Alipay) refreshes the balance', (tester) async {
      await openPage(tester);
      expect(find.text('50 点'), findsOneWidget);

      api.balance = withPoints(1250);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await settle(tester);

      expect(find.text('1250 点'), findsOneWidget);
    });
  });

  group('platforms other than Android', () {
    testWidgets('says "暂未开放" and calls no payment interface at all', (tester) async {
      await openPage(tester, supported: false);

      await buy(tester, '高级包');

      expect(find.text('暂未开放'), findsOneWidget);
      expect(api.createCalls, isEmpty);
      expect(launcher.installedChecks, 0);
      expect(launcher.payCalls, isEmpty);
    });
  });

  testWidgets('英文界面下账单页没有汉字，支付行为不变', (tester) async {
    AppLanguage.current = 'en';
    addTearDown(() => AppLanguage.current = 'zh');
    await openPage(tester, locale: testEn);
    // 套餐名来自服务端（FakeBillingApi），服务端可能返回中文，不算界面文案
    expectNoCjk(tester, allow: {'入门包', '标准包', '高级包', '专业包'});
    expect(find.textContaining('Alipay'), findsWidgets);
  });
}
