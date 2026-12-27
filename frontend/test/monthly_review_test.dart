import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/monthly_review.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';
import 'support/review_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('有数据：总数、各时段、延期的任务和能翻到的月份都读出来', () {
    final review = MonthlyReview.fromJson(reviewJson());

    expect(review.month, DateTime(2026, 12));
    expect((review.previousMonth, review.nextMonth), (DateTime(2026, 11), null));
    expect((review.total.planned, review.total.done, review.total.percent), (42, 27, 64));
    expect(review.periods.map((p) => p.period), ReviewPeriod.values);
    expect((review.periods.first.count.planned, review.periods.first.count.done, review.periods.first.count.percent), (11, 9, 81));
    final first = review.postponed.first;
    expect((first.id, first.title, first.date, first.postponeCount, first.done), ('7', '跑步', DateTime(2026, 12, 25), 2, false));
    expect(review.postponed[1].done, isTrue);
  });

  test('没有可以复盘的任务：百分比为空，两个列表为空', () {
    final review = MonthlyReview.fromJson(emptyReviewJson());

    expect((review.total.planned, review.total.percent), (0, null));
    expect(review.periods, isEmpty);
    expect(review.postponed, isEmpty);
    expect(review.nextMonth, DateTime(2026, 12));
  });

  test('不认识的时段跳过，不影响别的', () {
    final json = reviewJson();
    (json['periods'] as List).insert(1, {'period': 'midnight', 'planned': 1, 'done': 0, 'percent': 0});

    expect(MonthlyReview.fromJson(json).periods.map((p) => p.period), ReviewPeriod.values);
  });

  test('请求：不带月份取当月，带月份写成 YYYY-MM', () async {
    FlutterSecureStorage.setMockInitialValues({});
    final http = FakeHttp()..body = reviewJson();
    ApiService().init(httpClientAdapter: http);

    await ApiService().getMonthlyReview();
    await ApiService().getMonthlyReview(DateTime(2026, 9));

    String path(RequestOptions o) => o.path;
    expect(http.requests.map(path), ['/tasks/review', '/tasks/review']);
    expect(http.requests.map((o) => o.queryParameters), [<String, dynamic>{}, {'month': '2026-09'}]);
  });
}
