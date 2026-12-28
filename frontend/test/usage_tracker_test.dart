import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/services/analytics/usage_events.dart';
import 'package:mysecretary/services/analytics/usage_tracker.dart';
import 'package:shared_preferences/shared_preferences.dart';

final _uuid = RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$');

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late SharedPreferences prefs;
  late DateTime now;
  late List<({Map<String, dynamic> body, String token})> sent;
  late String? token;
  late int? status; // null：断网
  Completer<void>? gate;

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    prefs = await SharedPreferences.getInstance();
    now = DateTime.utc(2026, 12, 29, 1, 2, 3);
    sent = [];
    token = 'token-a';
    status = 204;
    gate = null;
    AppLanguage.current = 'zh';
  });

  UsageTracker make() => UsageTracker(
        platform: 'android',
        prefs: prefs,
        readToken: () async => token,
        send: (body, token) async {
          sent.add((body: jsonDecode(body) as Map<String, dynamic>, token: token));
          await gate?.future;
          if (status == null) throw const SocketException('offline');
          return status;
        },
        readVersion: () async => '1.2.3+45',
        now: () => now,
      );

  List<Map<String, dynamic>> stored(String account) => [
        for (final s in prefs.getStringList('usage_queue_$account') ?? <String>[]) jsonDecode(s) as Map<String, dynamic>,
      ];
  List<Map<String, dynamic>> events() => [for (final s in sent) ...(s.body['events'] as List).cast<Map<String, dynamic>>()];
  List<String> names(List<Map<String, dynamic>> list) => [for (final e in list) e['name'] as String];
  void copy(UsageTracker t, [int times = 1]) {
    for (var i = 0; i < times; i++) {
      t.record(UsageEvent.textCopied, {'what': 'message'});
    }
  }

  /// 在假时钟里跑，结束时停掉定时器
  void trackerTest(String name, Future<void> Function(WidgetTester tester, UsageTracker t) body) {
    testWidgets(name, (tester) async {
      final t = make();
      t.start();
      await tester.pump();
      await body(tester, t);
      t.dispose();
      await tester.pump();
    });
  }

  trackerTest('请求体按接口契约，序号从 0 递增', (tester, t) async {
    t.setAccount('1');
    t.record(UsageEvent.screenView, {'screen': '/chat'});
    t.record(UsageEvent.replySpoken);
    await t.send();

    final (:body, token: used) = sent.single;
    expect(used, 'token-a');
    expect({...body}..remove('events'), {'platform': 'android', 'appVersion': '1.2.3+45', 'language': 'zh'});
    final list = events();
    expect(list.first.keys, unorderedEquals(['id', 'name', 'at', 'session', 'seq', 'props']));
    expect(list.first['at'], '2026-12-29T01:02:03.000Z');
    expect(list.first['props'], {'screen': '/chat'});
    expect([for (final e in list) e['seq']], [0, 1]);
    expect({for (final e in list) e['session']}, {t.headers['X-Session-Id']});
    expect([for (final e in list) e['id'] as String], everyElement(matches(_uuid)));
    expect(list[0]['id'], isNot(list[1]['id']));
    expect(stored('1'), isEmpty);
  });

  trackerTest('请求头带会话、平台、版本', (tester, t) async {
    expect(t.headers['X-Session-Id'], matches(_uuid));
    expect({...t.headers}..remove('X-Session-Id'), {'X-Client-Platform': 'android', 'X-App-Version': '1.2.3+45'});
  });

  trackerTest('攒够 20 条就发，不到 20 条等 30 秒', (tester, t) async {
    t.setAccount('1');
    copy(t, 19);
    await tester.pump();
    expect(sent, isEmpty);
    copy(t);
    await tester.pump();
    expect(events(), hasLength(20));

    copy(t);
    await tester.pump(const Duration(seconds: 29));
    expect(sent, hasLength(1));
    await tester.pump(const Duration(seconds: 1));
    await tester.pump();
    expect(events(), hasLength(21));
    await tester.pump(const Duration(minutes: 5));
    expect(sent, hasLength(2), reason: '没有要发的就不发');
  });

  for (final (code, kept) in [(204, false), (400, false), (401, true), (429, true), (503, true), (null, true)]) {
    trackerTest('返回 $code：${kept ? '留着再发' : '删掉'}', (tester, t) async {
      t.setAccount('1');
      status = code;
      copy(t);
      final id = stored('1').single['id'];
      await t.send();
      expect(stored('1'), hasLength(kept ? 1 : 0));

      status = 204;
      await t.send();
      expect(events().map((e) => e['id']), kept ? [id, id] : [id]);
      expect(stored('1'), isEmpty);
    });
  }

  trackerTest('断网时不会每记一条就试着发一次', (tester, t) async {
    t.setAccount('1');
    status = null;
    copy(t, 40);
    await tester.pump();
    copy(t, 40);
    await tester.pump();
    expect(sent, hasLength(1));
  });

  trackerTest('一批最多 100 条，最多留 1000 条，丢最旧的', (tester, t) async {
    t.setAccount('1');
    status = null;
    copy(t, 1005);
    await tester.pump();
    expect(stored('1'), hasLength(1000));
    expect(stored('1').first['seq'], 5);

    sent.clear();
    status = 204;
    await t.send();
    expect([for (final s in sent) (s.body['events'] as List).length], List.filled(10, 100));
    expect(stored('1'), isEmpty);
  });

  trackerTest('发送途中新记的不会跟着删掉', (tester, t) async {
    t.setAccount('1');
    copy(t);
    gate = Completer();
    final sending = t.send();
    await tester.pump();
    t.record(UsageEvent.replySpoken);
    gate!.complete();
    await sending;
    expect(names(stored('1')), ['reply_spoken']);
  });

  testWidgets('打开时删掉所有账号超过 7 天的和读不懂的，并写回', (tester) async {
    String at(Duration ago) => jsonEncode({'id': '$ago', 'name': 'reply_spoken', 'at': now.subtract(ago).toIso8601String()});
    await prefs.setStringList('usage_queue_1', [at(const Duration(days: 8)), at(const Duration(days: 6)), '乱码']);
    await prefs.setStringList('usage_queue_2', [at(const Duration(days: 8))]);
    final t = make()..start();
    await tester.pump();
    expect(stored('1').map((e) => e['id']), ['${const Duration(days: 6)}']);
    expect(prefs.containsKey('usage_queue_2'), isFalse);
    t.dispose();
  });

  group('账号', () {
    trackerTest('每个账号一份，只发当前账号的', (tester, t) async {
      t.setAccount('1');
      copy(t);
      final session = t.headers['X-Session-Id'];
      t.setAccount(null); // 登录失效，不是用户退出：留着，等他再登录
      t.setAccount('2');
      token = 'token-b';
      t.record(UsageEvent.replySpoken);
      await t.send();
      expect(names(events()), ['reply_spoken']);
      expect(sent.single.token, 'token-b');
      expect(events().single['session'], isNot(session), reason: '两个账号不能共用一个会话编号');
      expect(names(stored('1')), ['text_copied']);
    });

    trackerTest('读令牌的时候换了账号：不发', (tester, t) async {
      t.setAccount('1');
      copy(t);
      final sending = t.send();
      t.setAccount('2');
      await sending;
      expect(sent, isEmpty);
      expect(stored('1'), hasLength(1));
    });

    trackerTest('退出登录：用自己的令牌发最后一次，不等结果，再清掉', (tester, t) async {
      t.setAccount('1');
      copy(t);
      gate = Completer(); // 网络一直没有回应
      await t.signingOut();
      token = null;
      t.setAccount(null);
      t.forget('1');
      await tester.pump();
      expect(names(events()), ['text_copied', 'signed_out']);
      expect(sent.single.token, 'token-a');
      expect(stored('1'), isEmpty);
      gate!.complete();
    });

    trackerTest('没登录时只留着「打开」这类，登录后再记；登录页上的操作不记', (tester, t) async {
      t.opened();
      t.record(UsageEvent.screenView, {'screen': '/login'});
      t.record(UsageEvent.appError, {'kind': 'native'});
      t.setAccount(null);
      expect(prefs.getKeys(), isEmpty);
      t.setAccount('1');
      await tester.pump();
      expect(names(stored('1')), ['app_open', 'app_error']);
      expect(stored('1').first['props'], {'source': 'icon', 'cold': true});
    });

    trackerTest('开关关着、测试账户：什么都不记，没发的也清掉', (tester, t) async {
      t.opened();
      t.setAccount('1', on: false);
      copy(t);
      expect(prefs.getKeys(), isEmpty);

      t.setAccount('1');
      copy(t);
      await tester.pump();
      expect(names(stored('1')), ['text_copied']);
      t.setAccount('1', on: false);
      await tester.pump();
      expect(prefs.containsKey('usage_queue_1'), isFalse);
      await t.send();
      expect(sent, isEmpty);
    });
  });

  group('会话', () {
    trackerTest('切后台：记用了多久并马上发；30 分钟内回来还是同一个会话', (tester, t) async {
      t.setAccount('1');
      final session = t.headers['X-Session-Id'];
      now = now.add(const Duration(seconds: 90));
      t.didChangeAppLifecycleState(AppLifecycleState.inactive);
      expect(stored('1'), isEmpty);
      t.didChangeAppLifecycleState(AppLifecycleState.paused);
      await tester.pump();
      expect(names(events()), ['app_background']);
      expect(events().single['props'], {'duration_s': 90});

      now = now.add(const Duration(minutes: 30));
      t.didChangeAppLifecycleState(AppLifecycleState.resumed);
      await tester.pump(const Duration(seconds: 1));
      expect(stored('1').single['props'], {'source': 'icon', 'cold': false});
      expect(stored('1').single['seq'], 1);
      expect(t.headers['X-Session-Id'], session);
    });

    trackerTest('离开超过 30 分钟：新会话，序号从 0 开始，补一条正在看的页面', (tester, t) async {
      t.setAccount('1');
      t.pageChanged('/chat');
      final session = t.headers['X-Session-Id'];
      t.didChangeAppLifecycleState(AppLifecycleState.paused);
      await tester.pump();
      now = now.add(const Duration(minutes: 31));
      t.didChangeAppLifecycleState(AppLifecycleState.resumed);
      expect(t.headers['X-Session-Id'], isNot(session));
      await tester.pump(const Duration(seconds: 1));
      expect(names(stored('1')), ['app_open', 'screen_view']);
      expect([for (final e in stored('1')) e['seq']], [0, 1]);
      expect(stored('1').last['props'], {'screen': '/chat'});
    });

    for (final (moment, tapFirst) in [('回到前台之前', true), ('回到前台之后', false)]) {
      trackerTest('点提醒回来（点击是$moment 送到的）：来源是提醒，先打开再点提醒', (tester, t) async {
        t.setAccount('1');
        t.didChangeAppLifecycleState(AppLifecycleState.paused);
        await tester.pump();
        if (tapFirst) t.reminderTapped('plugin:u-1');
        t.didChangeAppLifecycleState(AppLifecycleState.resumed);
        if (!tapFirst) t.reminderTapped('plugin:u-1');
        await tester.pump(const Duration(seconds: 1));
        expect([for (final e in stored('1')) (e['name'], e['props'])].toString(), [
          ('app_open', {'source': 'plugin_reminder', 'cold': false}),
          ('reminder_opened', {'kind': 'plugin'}),
        ].toString());
      });
    }

    trackerTest('正开着 App 时点提醒：不算又打开一次', (tester, t) async {
      t.setAccount('1');
      t.reminderTapped('123');
      expect([for (final e in stored('1')) (e['name'], e['props'])].toString(),
          [('reminder_opened', {'kind': 'task'})].toString());
    });
  });

  trackerTest('页面：带上从哪页来；不在清单里的不记', (tester, t) async {
    t.setAccount('1');
    t.pageChanged('/chat');
    t.pageChanged('/chat');
    t.pageChanged('/');
    t.pageChanged('/nowhere');
    t.pageChanged('/task/:id');
    await tester.pump();
    expect([for (final e in stored('1')) e['props']], [
      {'screen': '/chat'},
      {'screen': '/task/:id', 'from': '/chat'},
    ]);
  });

  trackerTest('权限：结果变了才记，换了账号重新算', (tester, t) async {
    t.setAccount('1');
    t.permission('microphone', false);
    t.permission('microphone', false);
    t.permission('microphone', true);
    t.permission('calendar', true);
    await tester.pump();
    expect([for (final e in stored('1')) e['props']], [
      {'permission': 'microphone', 'granted': false},
      {'permission': 'microphone', 'granted': true},
      {'permission': 'calendar', 'granted': true},
    ]);
    t.setAccount('2');
    t.permission('calendar', true);
    expect(stored('2'), hasLength(1));
  });

  testWidgets('读令牌、读版本出错都不抛到外面', (tester) async {
    final t = UsageTracker(
      platform: 'ios',
      prefs: prefs,
      readToken: () async => throw StateError('钥匙串坏了'),
      send: (_, __) async => 204,
      readVersion: () async => throw StateError('没有版本'),
    )..start();
    t.setAccount('1');
    copy(t, 25);
    await tester.pump();
    await t.send();
    await t.signingOut();
    expect(stored('1'), hasLength(26));
    expect(t.headers.containsKey('X-App-Version'), isFalse);
    t.dispose();
  });
}
