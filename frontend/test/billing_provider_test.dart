import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/credit_balance.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'support/billing_fakes.dart';

/// 每次去取都先等着，由测试决定哪一次先回来
class _SlowApi extends FakeBillingApi {
  final asked = <Completer<CreditBalance>>[];

  @override
  Future<CreditBalance> getBalance() {
    asked.add(Completer());
    return asked.last.future;
  }
}

CreditBalance points(int n) => CreditBalance(balance: n, estimatedReplies: n);

void main() {
  late _SlowApi api;
  late BillingNotifier billing;
  setUp(() {
    api = _SlowApi();
    billing = BillingNotifier(api);
  });
  int? now() => billing.state?.balance; // ignore: invalid_use_of_protected_member

  test('先去取的晚回来：是旧的，不用', () async {
    unawaited(billing.load());
    unawaited(billing.load());
    api.asked[1].complete(points(0));
    await pumpEventQueue();
    api.asked[0].complete(points(1));
    await pumpEventQueue();
    expect(now(), 0);
  });
  test('服务端说用完了：马上是零；这之前去取的不算，这之后取到的算', () async {
    unawaited(billing.load());
    billing.markEmpty();
    expect(now(), 0);
    api.asked[0].complete(points(1));
    await pumpEventQueue();
    expect(now(), 0);
    unawaited(billing.load());
    api.asked[1].complete(points(50));
    await pumpEventQueue();
    expect(now(), 50);
  });
  test('没取到：保持原样', () async {
    unawaited(billing.load());
    api.asked[0].complete(points(3));
    await pumpEventQueue();
    unawaited(billing.load());
    api.asked[1].completeError(Exception('没网'));
    await pumpEventQueue();
    expect(now(), 3);
  });
}
