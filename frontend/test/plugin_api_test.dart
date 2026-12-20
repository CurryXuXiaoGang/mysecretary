import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/services/api_error.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';

// 最小的 PluginSummary JSON
Map<String, dynamic> _summaryJson({bool installed = false}) => {
      'id': 'ai-news',
      'name': '每日AI新闻',
      'intro': '每天几条 AI 新闻',
      'icon': {'glyph': '📰', 'color': '#F59E0B'},
      'needsAccount': false,
      'hasDailyCard': true,
      'installed': installed,
    };

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeHttp http;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
    http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
  });

  // ---- getPlugins ----
  test('getPlugins：GET /plugins，返回 PluginSummary 列表', () async {
    http.body = [_summaryJson()];

    final plugins = await ApiService().getPlugins();

    expect(http.requests.single.method, 'GET');
    expect(http.requests.single.path, '/plugins');
    expect(plugins.length, 1);
    expect(plugins.first.id, 'ai-news');
    expect(plugins.first.installed, isFalse);
  });

  // ---- getPlugin ----
  test('getPlugin：GET /plugins/:id，返回 PluginDetail', () async {
    http.body = {
      ..._summaryJson(installed: true),
      'description': '详细说明',
      'dataLocation': '存在我们的服务器',
      'willDo': ['挑选新闻'],
      'cannotDo': ['读取日程'],
    };

    final detail = await ApiService().getPlugin('ai-news');

    expect(http.requests.single.method, 'GET');
    expect(http.requests.single.path, '/plugins/ai-news');
    expect(detail.summary.id, 'ai-news');
    expect(detail.description, '详细说明');
    expect(detail.willDo, ['挑选新闻']);
  });

  // ---- installPlugin ----
  test('installPlugin：POST /plugins/:id/installation', () async {
    http.body = {'installed': true};

    await ApiService().installPlugin('ai-news');

    expect(http.requests.single.method, 'POST');
    expect(http.requests.single.path, '/plugins/ai-news/installation');
  });

  // ---- uninstallPlugin ----
  test('uninstallPlugin：DELETE /plugins/:id/installation', () async {
    http.body = {'installed': false};

    await ApiService().uninstallPlugin('ai-news');

    expect(http.requests.single.method, 'DELETE');
    expect(http.requests.single.path, '/plugins/ai-news/installation');
  });

  // ---- getPluginPage ----
  test('getPluginPage：GET /plugins/:id/page?name=home（缺省）', () async {
    http.body = {'title': '每日AI新闻', 'blocks': []};

    final page = await ApiService().getPluginPage('ai-news');

    final req = http.requests.single;
    expect(req.method, 'GET');
    expect(req.path, '/plugins/ai-news/page');
    expect(req.queryParameters['name'], 'home');
    expect(page.title, '每日AI新闻');
  });

  test('getPluginPage：name 参数透传', () async {
    http.body = {'title': '搜索结果', 'blocks': []};

    await ApiService().getPluginPage('ai-news', name: 'search');

    expect(http.requests.single.queryParameters['name'], 'search');
  });

  // ---- runPluginAction ----
  test('runPluginAction：POST /plugins/:id/actions，请求体含 action、payload、text', () async {
    http.body = {'toast': '操作成功'};

    final result = await ApiService().runPluginAction(
      'ai-news',
      'do_generate',
      payload: {'foo': 'bar'},
      text: '用户输入',
    );

    final req = http.requests.single;
    expect(req.method, 'POST');
    expect(req.path, '/plugins/ai-news/actions');
    expect(req.data, {'action': 'do_generate', 'payload': {'foo': 'bar'}, 'text': '用户输入'});
    expect(result.toast, '操作成功');
    expect(result.page, isNull);
  });

  test('runPluginAction：没有 payload/text 时不放进请求体', () async {
    http.body = {'page': {'title': '新页', 'blocks': []}};

    final result = await ApiService().runPluginAction('ai-news', 'refresh');

    expect(http.requests.single.data, {'action': 'refresh'});
    expect(result.page?.title, '新页');
  });

  // ---- getPluginDailyCards ----
  test('getPluginDailyCards：GET /plugins/daily-cards，返回 PluginCardRecord 列表', () async {
    http.body = [
      {
        'pluginId': 'ai-news',
        'pluginName': '每日AI新闻',
        'card': {'title': '今日 AI 新闻', 'blocks': []},
      },
    ];

    final cards = await ApiService().getPluginDailyCards();

    final req = http.requests.single;
    expect(req.method, 'GET');
    expect(req.path, '/plugins/daily-cards');
    expect(cards.length, 1);
    expect(cards.first.pluginId, 'ai-news');
    expect(cards.first.pluginName, '每日AI新闻');
  });

  // ---- 错误状态码：errorMessageOf 能取到中文 message ----
  test('403：errorMessageOf 取到「请先安装这个插件」', () async {
    http.statusOf = (_) => 403;
    http.body = {'statusCode': 403, 'message': '请先安装这个插件'};

    Object? err;
    try {
      await ApiService().getPluginPage('ai-news');
    } catch (e) {
      err = e;
    }

    expect(err, isNotNull);
    expect(errorMessageOf(err!), '请先安装这个插件');
  });

  test('404：errorMessageOf 取到「插件不存在」', () async {
    http.statusOf = (_) => 404;
    http.body = {'statusCode': 404, 'message': '插件不存在'};

    Object? err;
    try {
      await ApiService().getPlugin('no-such-plugin');
    } catch (e) {
      err = e;
    }

    expect(errorMessageOf(err!), '插件不存在');
  });

  test('502：errorMessageOf 取到中文 message', () async {
    http.statusOf = (_) => 502;
    http.body = {'statusCode': 502, 'message': '插件返回的内容有问题，暂时打不开'};

    Object? err;
    try {
      await ApiService().getPluginPage('ai-news');
    } catch (e) {
      err = e;
    }

    expect(errorMessageOf(err!), '插件返回的内容有问题，暂时打不开');
  });
}
