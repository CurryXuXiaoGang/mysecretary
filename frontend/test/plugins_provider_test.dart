import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/providers/language_provider.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/fake_http.dart';

Map<String, dynamic> _summaryJson({
  String id = 'ai-news',
  bool installed = false,
  bool hasDailyCard = true,
}) =>
    {
      'id': id,
      'name': '每日AI新闻',
      'intro': '每天几条 AI 新闻',
      'icon': {'glyph': '📰', 'color': '#F59E0B'},
      'needsAccount': false,
      'hasDailyCard': hasDailyCard,
      'installed': installed,
    };

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeHttp http;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
    http = FakeHttp()..body = [_summaryJson()];
    ApiService().init(httpClientAdapter: http);
  });

  PluginsNotifier build() => PluginsNotifier();

  test('初始状态：loading 为 true，列表为空、无错误', () {
    final n = build();
    expect(n.state.plugins, isEmpty);
    expect(n.state.loading, isTrue);
    expect(n.state.error, isNull);
  });

  test('构造后自动加载：不手动调 load() 也能得到列表', () async {
    final n = build();
    // 刚构造完，load() 还在进行中
    expect(n.state.loading, isTrue);
    // 等构造函数里的 load() 完成
    // 有上限的轮询：避免全套测试并发跑时固定等待不够用的问题
    final sw = Stopwatch()..start();
    while (n.state.loading && sw.elapsed < const Duration(seconds: 5)) {
      await Future<void>.delayed(const Duration(milliseconds: 10));
    }
    expect(n.state.plugins.length, 1);
    expect(n.state.plugins.first.id, 'ai-news');
    expect(n.state.loading, isFalse);
  });

  test('load() 成功：列表填入插件，loading 变回 false', () async {
    final n = build();
    await n.load();
    expect(n.state.plugins.length, 1);
    expect(n.state.plugins.first.id, 'ai-news');
    expect(n.state.loading, isFalse);
    expect(n.state.error, isNull);
  });

  test('load() 失败：error 有值，loading 为 false，列表不变', () async {
    http.statusOf = (_) => 500;
    http.body = {'message': 'internal error'};
    final n = build();
    await n.load();
    expect(n.state.error, isNotNull);
    expect(n.state.loading, isFalse);
    expect(n.state.plugins, isEmpty);
  });

  test('installed getter：只返回 installed: true 的插件', () async {
    http.body = [_summaryJson(installed: true), _summaryJson(id: 'other', installed: false)];
    final n = build();
    await n.load();
    expect(n.state.installed.length, 1);
    expect(n.state.installed.first.id, 'ai-news');
  });

  test('hasDailyCardPlugin：installed 里有 hasDailyCard: true 时为 true', () async {
    http.body = [_summaryJson(installed: true, hasDailyCard: true)];
    final n = build();
    await n.load();
    expect(n.state.hasDailyCardPlugin, isTrue);
  });

  test('hasDailyCardPlugin：没有已安装的插件时为 false', () async {
    http.body = [_summaryJson(installed: false, hasDailyCard: true)];
    final n = build();
    await n.load();
    expect(n.state.hasDailyCardPlugin, isFalse);
  });

  test('fetchDetail()：只换掉列表里的这一行；列表里没有的不加进去', () async {
    http.bodyOf = (o) => o.path == '/plugins'
        ? [_summaryJson(installed: true), _summaryJson(id: 'feishu-notes')]
        : {..._summaryJson(id: o.path.split('/').last, installed: true), 'description': '', 'dataLocation': ''};
    final n = build();
    await n.load();
    await n.fetchDetail('feishu-notes');
    await n.fetchDetail('someone-else');
    expect(n.state.plugins.map((p) => (p.id, p.installed)), [('ai-news', true), ('feishu-notes', true)]);
  });

  group('先发的请求后到，不盖掉后发的', () {
    /// 服务端收到请求时就答好了：第一次问到的 ai-news 是已安装，之后都是没安装。
    /// 第一次的回答（[status]）扣着，等到完成返回的 Completer 才送到。列表里的 other 一直是已安装
    Completer<void> delayFirst({int status = 200}) {
      final arrives = Completer<void>();
      var asked = 0;
      http
        ..beforeFetch = (o) {
          final turn = ++asked;
          final row = _summaryJson(installed: turn == 1);
          o.extra['status'] = turn == 1 ? status : 200;
          o.extra['answer'] = o.path == '/plugins'
              ? [row, _summaryJson(id: 'other', installed: true)]
              : {...row, 'description': '', 'dataLocation': ''};
          return turn == 1 ? arrives.future : Future<void>.value();
        }
        ..statusOf = ((o) => o.extra['status'] as int)
        ..bodyOf = (o) => o.extra['answer'] as Object;
      return arrives;
    }

    Future<PluginsNotifier> loaded() async {
      http.body = [_summaryJson(), _summaryJson(id: 'other')];
      final n = build();
      await n.load();
      return n;
    }

    bool installed(PluginsNotifier n, String id) => n.state.plugins.singleWhere((p) => p.id == id).installed;

    for (final (first, second) in [('列表', '列表'), ('列表', '详情'), ('详情', '列表'), ('详情', '详情')]) {
      test('先问$first，后问$second', () async {
        final n = await loaded();
        final arrives = delayFirst();
        Future<void> ask(String what) => what == '列表' ? n.load() : n.fetchDetail('ai-news');
        final early = ask(first);
        await ask(second);
        arrives.complete();
        await early;
        expect(installed(n, 'ai-news'), isFalse);
        expect(n.state.loading, isFalse);
      });
    }

    test('旧列表里，详情没有单独问过的插件照常更新', () async {
      final n = await loaded();
      final arrives = delayFirst();
      final early = n.load();
      await n.fetchDetail('ai-news');
      arrives.complete();
      await early;
      expect(installed(n, 'other'), isTrue);
    });

    test('卸载失败之前列表又取过一次：留着新取的，不退回点卸载时的', () async {
      final n = await loaded();
      final arrives = delayFirst(status: 500);
      final uninstalling = n.uninstall('ai-news');
      await n.load();
      arrives.complete();
      await expectLater(uninstalling, throwsA(isA<DioException>()));
      expect(installed(n, 'other'), isTrue);
    });

    test('先发的列表后来才失败：不把已经取到的列表换成出错', () async {
      final n = await loaded();
      final arrives = delayFirst(status: 500);
      final early = n.load();
      await n.load();
      arrives.complete();
      await early;
      expect(n.state.error, isNull);
      expect(installed(n, 'other'), isTrue);
    });
  });

  test('install() 成功：调用 POST /plugins/:id/installation，之后列表里该插件变为 installed', () async {
    http.body = [_summaryJson(installed: false)];
    final n = build();
    await n.load();
    expect(n.state.plugins.first.installed, isFalse);

    // install 时：先 POST，再 GET 返回更新后列表
    http.bodyOf = (req) {
      if (req.method == 'POST') return {'installed': true};
      return [_summaryJson(installed: true)];
    };
    await n.install('ai-news');

    expect(n.state.plugins.first.installed, isTrue);
    final postReq = http.requests.where((r) => r.method == 'POST').last;
    expect(postReq.path, '/plugins/ai-news/installation');
  });

  test('install() 失败：状态还原，DioException 向上抛', () async {
    http.body = [_summaryJson(installed: false)];
    final n = build();
    await n.load();
    final prevPlugins = List.of(n.state.plugins);

    http.statusOf = (_) => 404;
    http.body = {'statusCode': 404, 'message': '插件不存在'};

    await expectLater(n.install('ai-news'), throwsA(isA<DioException>()));
    expect(n.state.plugins.map((p) => p.installed).toList(),
        prevPlugins.map((p) => p.installed).toList());
  });

  test('uninstall() 成功：调用 DELETE，之后列表里该插件变为未安装', () async {
    http.body = [_summaryJson(installed: true)];
    final n = build();
    await n.load();

    http.bodyOf = (req) {
      if (req.method == 'DELETE') return {'installed': false};
      return [_summaryJson(installed: false)];
    };
    await n.uninstall('ai-news');

    expect(n.state.plugins.first.installed, isFalse);
    final deleteReq = http.requests.where((r) => r.method == 'DELETE').last;
    expect(deleteReq.path, '/plugins/ai-news/installation');
  });

  test('uninstall() 失败：状态还原，错误向上抛', () async {
    http.body = [_summaryJson(installed: true)];
    final n = build();
    await n.load();
    final prevInstalled = n.state.plugins.first.installed;

    http.statusOf = (_) => 403;
    http.body = {'statusCode': 403, 'message': '请先安装这个插件'};

    await expectLater(n.uninstall('ai-news'), throwsA(isA<DioException>()));
    expect(n.state.plugins.first.installed, prevInstalled);
  });

  test('切换语言后重新拉目录', () async {
    SharedPreferences.setMockInitialValues({});
    final container = ProviderContainer();
    addTearDown(container.dispose);
    container.read(pluginsProvider);
    await Future<void>.delayed(Duration.zero);
    int getPluginsCalls() => http.requests.where((r) => r.path == '/plugins').length;
    final before = getPluginsCalls();
    await container.read(languageProvider.notifier).choose('en');
    for (var i = 0; i < 20 && getPluginsCalls() == before; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 10));
    }
    expect(getPluginsCalls(), before + 1);
  });
}
