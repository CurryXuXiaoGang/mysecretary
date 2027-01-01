import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/monthly_review.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';
import 'support/review_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('有数据：总数、各时段、延期的任务和能翻到的周期都读出来', () {
    final review = PeriodReview.fromJson(reviewJson());

    expect((review.view, review.period), (ReviewView.month, '2026-12'));
    expect((review.previous, review.next), ('2026-11', null));
    expect((review.total.planned, review.total.done, review.total.percent), (42, 27, 64));
    expect(review.periods.map((p) => p.period), ReviewPeriod.values);
    expect((review.periods.first.count.planned, review.periods.first.count.done, review.periods.first.count.percent), (11, 9, 81));
    final first = review.postponed.first;
    expect((first.id, first.title, first.date, first.postponeCount, first.done), ('7', '跑步', DateTime(2026, 12, 25), 2, false));
    expect(review.postponed[1].done, isTrue);
  });

  test('没有可以复盘的任务：百分比为空，两个列表为空', () {
    final review = PeriodReview.fromJson(emptyReviewJson());

    expect((review.total.planned, review.total.percent), (0, null));
    expect(review.periods, isEmpty);
    expect(review.postponed, isEmpty);
    expect(review.next, '2026-12');
  });

  test('不认识的时段跳过，不影响别的', () {
    final json = reviewJson();
    (json['periods'] as List).insert(1, {'period': 'midnight', 'planned': 1, 'done': 0, 'percent': 0});

    expect(PeriodReview.fromJson(json).periods.map((p) => p.period), ReviewPeriod.values);
  });

  Map<String, dynamic> goalJson(String id, String outcome, {int level = 2, String? note}) => {
        'id': id,
        'title': '目标$id',
        'level': level,
        'periodStart': '2026-12-01',
        'periodEnd': '2026-12-31',
        'outcome': outcome,
        'note': note,
      };

  test('目标：达成了、没做到、还没确认、进行中四种结果，连同原因和计数都读出来', () {
    final review = PeriodReview.fromJson(reviewJson()
      ..['goals'] = [
        goalJson('1', 'achieved', level: 1),
        goalJson('2', 'missed', note: '加班太多'),
        goalJson('3', 'unconfirmed', level: 3),
        goalJson('4', 'ongoing'),
      ]
      ..['goalCounts'] = {'total': 23, 'achieved': 9, 'unconfirmed': 5});

    expect(review.goals.map((g) => g.outcome), GoalOutcome.values);
    final missed = review.goals[1];
    expect((missed.id, missed.title, missed.level, missed.due, missed.note), ('2', '目标2', 2, DateTime(2026, 12, 31), '加班太多'));
    expect(review.goals.first.note, isNull);
    expect(review.goalCounts, (total: 23, achieved: 9, unconfirmed: 5));
  });

  test('不认识的结果跳过那一个目标，别的照常，计数不变', () {
    final review = PeriodReview.fromJson(reviewJson()
      ..['goals'] = [goalJson('1', 'achieved'), goalJson('2', 'paused'), goalJson('3', 'ongoing')]
      ..['goalCounts'] = {'total': 3, 'achieved': 1, 'unconfirmed': 0});

    expect(review.goals.map((g) => g.id), ['1', '3']);
    expect(review.goalCounts, (total: 3, achieved: 1, unconfirmed: 0));
  });

  test('没有目标那几项：当作没有目标；之前到期、以后到期是空的', () {
    final review = PeriodReview.fromJson(reviewJson()
      ..remove('goals')
      ..remove('goalCounts'));

    expect(review.goals, isEmpty);
    expect(review.goalCounts, (total: 0, achieved: 0, unconfirmed: 0));
    expect((review.overdueGoals.length, review.overdueCount, review.laterGoals.length, review.laterCount), (0, 0, 0, 0));
  });

  test('季目标、不拆任务、会删几次练习、之前到期和以后到期都读出来；没给的取默认值', () {
    final review = PeriodReview.fromJson(reviewJson()
      ..['overdueGoals'] = [goalJson('5', 'unconfirmed', level: 5)..addAll({'split': false, 'practices': 3})]
      ..['overdueCount'] = 2
      ..['laterGoals'] = [goalJson('6', 'ongoing')]
      ..['laterCount'] = 1);

    final overdue = review.overdueGoals.single;
    expect((overdue.level, overdue.split, overdue.practices, review.overdueCount), (5, false, 3, 2));
    final later = review.laterGoals.single;
    expect((later.split, later.practices, review.laterCount), (true, 0, 1));
  });

  test('视图看编号的格式', () {
    for (final (period, view) in [('2026W53', ReviewView.week), ('2026-12', ReviewView.month), ('2026-Q4', ReviewView.quarter), ('2026', ReviewView.year)]) {
      expect(PeriodReview.fromJson(reviewJson()..['period'] = period).view, view, reason: period);
    }
  });

  FakeHttp fake(Object body) {
    FlutterSecureStorage.setMockInitialValues({});
    final http = FakeHttp()..body = body;
    ApiService().init(httpClientAdapter: http);
    return http;
  }

  test('建议：没写过返回空；写过的读出正文、什么时候写的和是否过时；带周期编号', () async {
    final http = fake({'advice': null});

    expect(await ApiService().getReviewAdvice('2026W53'), isNull);

    http.body = {
      'advice': {'text': '第一条\n第二条', 'writtenAt': '2026-12-31T10:00:00.000Z', 'outdated': true},
    };
    final advice = await ApiService().getReviewAdvice('2026-Q4');

    expect((advice!.text, advice.writtenAt, advice.outdated), ('第一条\n第二条', DateTime.utc(2026, 12, 31, 10), true));
    expect(http.requests.map((o) => (o.method, o.path)), [('GET', '/review-advice'), ('GET', '/review-advice')]);
    expect(http.requests.map((o) => o.queryParameters), [{'period': '2026W53'}, {'period': '2026-Q4'}]);
  });

  test('写建议：POST 正文带周期，页面上没有显示着的就不带 seen，返回写好的那份', () async {
    final http = fake({
      'advice': {'text': '下个月少排一点', 'writtenAt': '2026-12-31T10:00:00.000Z', 'outdated': false},
    });

    final advice = await ApiService().writeReviewAdvice('2026');

    expect((advice.text, advice.outdated), ('下个月少排一点', false));
    final request = http.requests.single;
    expect((request.method, request.path), ('POST', '/review-advice'));
    expect(request.data, {'period': '2026'});
  });

  test('重写：seen 是现在显示的那份什么时候写的，和服务端给的一字不差', () async {
    for (final writtenAt in ['2026-12-27T04:00:00.123Z', '2026-12-27T04:00:00.000Z']) {
      final http = fake({'advice': adviceJson(writtenAt: writtenAt)});

      final shown = await ApiService().getReviewAdvice('2026-12');
      await ApiService().writeReviewAdvice('2026-12', seen: shown!.writtenAt);

      expect(http.requests.last.data, {'period': '2026-12', 'seen': writtenAt});
    }
  });

  test('写建议最多等 45 秒：服务端光调模型就可能 25 秒，等短了会报没网，其实已经写好扣了点；取建议照旧 30 秒', () async {
    final http = fake({'advice': adviceJson()});

    await ApiService().getReviewAdvice('2026-12');
    await ApiService().writeReviewAdvice('2026-12');

    expect(http.requests.map((o) => (o.method, o.receiveTimeout)),
        [('GET', const Duration(seconds: 30)), ('POST', const Duration(seconds: 45))]);
  });

  test('复盘请求：都不带是当月，带视图或周期', () async {
    final http = fake(reviewJson());

    await ApiService().getReview();
    await ApiService().getReview(view: ReviewView.quarter);
    await ApiService().getReview(period: '2026W53');

    expect(http.requests.map((o) => o.path).toSet(), {'/tasks/review'});
    expect(http.requests.map((o) => o.queryParameters), [<String, dynamic>{}, {'view': 'quarter'}, {'period': '2026W53'}]);
  });

  test('记结果和选目标的请求：原因不给就不带，给空的照带；不归传 null', () async {
    final http = fake({'success': true});

    await ApiService().setGoalOutcome('9', 2);
    await ApiService().setGoalOutcome('9', 4, note: '');
    await ApiService().setTaskGoal('7', '9');
    await ApiService().setTaskGoal('7', null);

    expect(http.requests.map((o) => (o.method, o.path)), [
      ('PATCH', '/tasks/9/outcome'), ('PATCH', '/tasks/9/outcome'), ('PATCH', '/tasks/7/goal'), ('PATCH', '/tasks/7/goal'),
    ]);
    expect(http.requests.map((o) => o.data), [{'status': 2}, {'status': 4, 'note': ''}, {'goalId': '9'}, {'goalId': null}]);
  });
}
