import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/models/alipay_order.dart';
import 'package:mysecretary/services/alipay_payment.dart';
import 'support/billing_fakes.dart';

void main() {
  late FakeBillingApi api;
  late FakeAlipayLauncher launcher;
  late List<Duration> waits;
  late AlipayPaymentFlow flow;

  setUp(() {
    api = FakeBillingApi();
    launcher = FakeAlipayLauncher();
    waits = [];
    flow = AlipayPaymentFlow(api: api, launcher: launcher, maxPolls: 5, delay: (d) async => waits.add(d));
  });

  test('pays for a package: creates the order, hands the signed string to Alipay, and succeeds only when the server says paid', () async {
    api.statusQueue.addAll([FakeBillingApi.pending('7'), FakeBillingApi.paid('7', 600)]);

    final result = await flow.pay(packageCode: 'standard');

    expect(result.outcome, PaymentOutcome.paid);
    expect(result.points, 600);
    expect(api.createCalls, [{'packageCode': 'standard'}]);
    expect(launcher.payCalls, ['signed-order-string']);
    expect(api.statusCalls, 2);
  });

  test('the Alipay result is only a hint: even "9000 success" is not success until the server agrees', () async {
    launcher.result = '9000';
    final result = await flow.pay(packageCode: 'standard'); // 服务端一直是待支付
    expect(result.outcome, PaymentOutcome.stillPending);
    expect(result.points, 0);
  });

  test('cancel (6001) is reported at once without asking the server about the order', () async {
    launcher.result = '6001';
    final result = await flow.pay(packageCode: 'standard');
    expect(result.outcome, PaymentOutcome.cancelled);
    expect(api.statusCalls, 0);
  });

  test('failure (4000) is reported as failed', () async {
    launcher.result = '4000';
    expect((await flow.pay(packageCode: 'standard')).outcome, PaymentOutcome.failed);
  });

  for (final unknown in [null, '8000', '6004', '6002', '5000']) {
    test('result ${unknown ?? "none"} is unknown: it keeps confirming with the server and credits once it is paid', () async {
      launcher.result = unknown;
      api.statusQueue.addAll([FakeBillingApi.pending('7'), FakeBillingApi.pending('7'), FakeBillingApi.paid('7', 600)]);
      final result = await flow.pay(packageCode: 'standard');
      expect(result.outcome, PaymentOutcome.paid);
      expect(api.statusCalls, 3);
    });
  }

  test('an exception from the Alipay plugin is treated as an unknown result, not a failure', () async {
    launcher.payError = Exception('plugin crashed');
    api.statusQueue.add(FakeBillingApi.paid('7', 600));
    expect((await flow.pay(packageCode: 'standard')).outcome, PaymentOutcome.paid);
  });

  test('tells the caller when it moves to the confirming stage, once', () async {
    var confirming = 0;
    api.statusQueue.add(FakeBillingApi.paid('7', 600));
    await flow.pay(packageCode: 'standard', onConfirming: () => confirming++);
    expect(confirming, 1);
  });

  test('does not announce confirming when the user cancelled', () async {
    launcher.result = '6001';
    var confirming = 0;
    await flow.pay(packageCode: 'standard', onConfirming: () => confirming++);
    expect(confirming, 0);
  });

  test('stops asking after the bounded number of tries and reports still pending, waiting 2 seconds between tries', () async {
    final result = await flow.pay(packageCode: 'standard');
    expect(result.outcome, PaymentOutcome.stillPending);
    expect(api.statusCalls, 5);
    expect(waits, List.filled(4, const Duration(seconds: 2)));
  });

  test('by default asks every 2 seconds for about 60 seconds', () {
    final defaults = AlipayPaymentFlow(api: api, launcher: launcher);
    expect(defaults.pollInterval, const Duration(seconds: 2));
    expect(defaults.pollInterval * defaults.maxPolls, const Duration(seconds: 60));
  });

  test('a network error while asking does not end the confirmation', () async {
    api.statusQueue.addAll([Exception('offline'), Exception('offline'), FakeBillingApi.paid('7', 600)]);
    expect((await flow.pay(packageCode: 'standard')).outcome, PaymentOutcome.paid);
  });

  test('a closed order is a failed payment', () async {
    api.statusQueue.add(FakeBillingApi.closed('7'));
    expect((await flow.pay(packageCode: 'standard')).outcome, PaymentOutcome.failed);
  });

  test('without Alipay installed it says so and creates no order', () async {
    launcher.installed = false;
    final result = await flow.pay(packageCode: 'standard');
    expect(result.outcome, PaymentOutcome.notInstalled);
    expect(api.createCalls, isEmpty);
    expect(launcher.payCalls, isEmpty);
  });

  test('an order the server rejects is an error with the server message, and Alipay is never opened', () async {
    api.createError = apiError(400, {'message': '套餐不存在'});
    final result = await flow.pay(packageCode: 'nope');
    expect(result.outcome, PaymentOutcome.error);
    expect(result.message, '套餐不存在');
    expect(launcher.payCalls, isEmpty);
  });

  test('an order without a payment string is an error', () async {
    api.order = const AlipayOrder(orderId: '7', status: OrderStatus.pending);
    final result = await flow.pay(packageCode: 'standard');
    expect(result.outcome, PaymentOutcome.error);
    expect(launcher.payCalls, isEmpty);
  });

  test('development-mode servers that credit at once need no Alipay at all', () async {
    api.order = const AlipayOrder(orderId: '7', status: OrderStatus.paid, pointsAdded: 600);
    final result = await flow.pay(packageCode: 'standard');
    expect(result.outcome, PaymentOutcome.paid);
    expect(result.points, 600);
    expect(launcher.payCalls, isEmpty);
  });

  test('英文下 place order 失败得到的消息是英文', () async {
    AppLanguage.current = 'en';
    addTearDown(() => AppLanguage.current = 'zh');
    api.order = const AlipayOrder(orderId: '7', status: OrderStatus.pending);
    final result = await flow.pay(packageCode: 'standard');
    expect(result.outcome, PaymentOutcome.error);
    expect(result.message, "Couldn't place the order. Please try again later.");
  });
}
