import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/api_error.dart';
import 'package:mysecretary/models/recipe_draft.dart';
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

  // ─── getPluginBuilder ────────────────────────────────────────────────────────

  test('getPluginBuilder：GET /plugins/builder', () async {
    http.body = {
      'canCreate': true,
      'purposes':  [],
      'colors':    ['#7C3AED', '#2563EB'],
      'limits':    {'name': 12},
    };
    final info = await ApiService().getPluginBuilder();
    expect(http.requests.single.method, 'GET');
    expect(http.requests.single.path,   '/plugins/builder');
    expect(info.canCreate,              isTrue);
    expect(info.colors.length,          2);
  });

  // ─── previewRecipe ───────────────────────────────────────────────────────────

  test('previewRecipe：POST /plugins/mine/preview，返回 RecipePreview', () async {
    http.body = {
      'detail': {
        'id': 'u-preview0', 'name': '测试插件', 'intro': '…',
        'icon': {'glyph': '测', 'color': '#7C3AED'},
        'needsAccount': false, 'hasDailyCard': false, 'installed': true, 'mine': true,
        'description': '测试说明', 'dataLocation': '账号里', 'willDo': [], 'cannotDo': [],
      },
      'page':      {'title': '测试', 'blocks': []},
      'dailyCard': null,
      'examples':  ['记录一下'],
    };
    final preview = await ApiService().previewRecipe({
      'name': '测试插件', 'icon': {'glyph': '测', 'color': '#7C3AED'}, 'intro': '…', 'abilities': [],
    });
    expect(http.requests.single.method,         'POST');
    expect(http.requests.single.path,           '/plugins/mine/preview');
    expect(preview.detail.summary.name,         '测试插件');
    expect(preview.detail.summary.mine,         isTrue);
    expect(preview.examples,                    ['记录一下']);
    expect(preview.dailyCard,                   isNull);
  });

  test('previewRecipe 400 时抛 RecipeInvalidException，issues 解析正确', () async {
    http.statusOf = (_) => 400;
    http.body = {
      'message': '名字太长',
      'issues':  [{'path': 'name', 'reason': '名字要 1–12 个字符'}],
    };
    await expectLater(
      ApiService().previewRecipe({
        'name': '名' * 13, 'icon': {'glyph': '测', 'color': '#7C3AED'}, 'intro': '',
      }),
      throwsA(isA<RecipeInvalidException>()
          .having((e) => e.issues.length,       'issues.length', 1)
          .having((e) => e.issues.first.path,   'path',          'name')
          .having((e) => e.issues.first.reason, 'reason',        '名字要 1–12 个字符')),
    );
  });

  // ─── previewScenes 和 tryRecipe ─────────────────────────────────────────────

  test('previewScenes：POST /plugins/mine/preview，返回按场合排好的样子', () async {
    http.body = {
      'scenes': [
        {'type': 'daily', 'ai': false, 'card': {'title': '每日一句', 'blocks': [{'type': 'text', 'text': '先完成，再完美'}]}},
        {'type': 'page', 'blocks': []},
      ],
    };
    final scenes = await ApiService().previewScenes({'name': '每日一句'});
    expect(http.requests.single.method, 'POST');
    expect(http.requests.single.path, '/plugins/mine/preview');
    expect(http.requests.single.data, {'name': '每日一句'});
    expect(scenes.map((s) => s.runtimeType), [DailyScene, PageScene]);
  });

  test('previewScenes 400 时抛 RecipeInvalidException', () async {
    http.statusOf = (_) => 400;
    http.body = {'message': '还没写名字', 'issues': [{'path': 'name', 'reason': '还没写名字'}]};
    await expectLater(
      ApiService().previewScenes({'name': ''}),
      throwsA(isA<RecipeInvalidException>().having((e) => e.issues.single.reason, 'reason', '还没写名字')),
    );
  });

  test('tryRecipe：POST /plugins/mine/try，带要求和给的内容，返回写好的文字', () async {
    http.body = {'text': '本周完成：登录页改版'};
    final text = await ApiService().tryRecipe(daily: false, prompt: '写成三段', material: '改了登录页');
    expect(http.requests.single.method, 'POST');
    expect(http.requests.single.path, '/plugins/mine/try');
    expect(http.requests.single.data, {'mode': 'write', 'prompt': '写成三段', 'material': '改了登录页'});
    expect(text, '本周完成：登录页改版');
  });

  test('tryRecipe：每天现写的不带材料', () async {
    http.body = {'text': '慢慢来'};
    await ApiService().tryRecipe(daily: true, prompt: '写一句打气的话');
    expect(http.requests.single.data, {'mode': 'daily', 'prompt': '写一句打气的话'});
  });

  test('tryRecipe：点数不够、没写出来时，errorMessageOf 取得到后端写的原因', () async {
    for (final (status, message) in [(402, '点数不够，充值后才能让 AI 写'), (502, '这次没写出来，没有扣点。稍后再试')]) {
      http.statusOf = (_) => status;
      http.body = {'message': message, 'code': 'INSUFFICIENT_CREDITS'};
      Object? err;
      try {
        await ApiService().tryRecipe(daily: true, prompt: '写一句');
      } catch (e) {
        err = e;
      }
      expect(errorMessageOf(err!), message);
    }
  });

  // ─── createRecipe ────────────────────────────────────────────────────────────

  test('createRecipe：POST /plugins/mine，返回 id', () async {
    http.body = {'id': 'u-abc12345'};
    final id = await ApiService().createRecipe({
      'name': '测试', 'icon': {'glyph': '测', 'color': '#7C3AED'}, 'intro': '…', 'abilities': [],
    });
    expect(http.requests.single.method, 'POST');
    expect(http.requests.single.path,   '/plugins/mine');
    expect(id,                          'u-abc12345');
  });

  test('createRecipe 400 时抛 RecipeInvalidException，issues 解析正确', () async {
    http.statusOf = (_) => 400;
    http.body = {
      'message': '最多 20 个自建插件',
      'issues':  [{'path': 'plugins', 'reason': '最多 20 个自建插件'}],
    };
    await expectLater(
      ApiService().createRecipe({
        'name': '测试', 'icon': {'glyph': '测', 'color': '#7C3AED'}, 'intro': '…', 'abilities': [],
      }),
      throwsA(isA<RecipeInvalidException>()
          .having((e) => e.issues.single.path,   'path',   'plugins')
          .having((e) => e.issues.single.reason, 'reason', '最多 20 个自建插件')),
    );
  });

  // ─── getRecipe ───────────────────────────────────────────────────────────────

  test('getRecipe：GET /plugins/mine/:id，含 hasRecords', () async {
    http.body = {
      'id':         'u-abc12345',
      'package':    {'name': '测试', 'icon': {'glyph': '测', 'color': '#7C3AED'}, 'intro': '…'},
      'needsFix':   false,
      'hasRecords': true,
    };
    final result = await ApiService().getRecipe('u-abc12345');
    expect(http.requests.single.method, 'GET');
    expect(http.requests.single.path,   '/plugins/mine/u-abc12345');
    expect(result.package['name'],      '测试');
    expect(result.needsFix,             isFalse);
    expect(result.hasRecords,           isTrue);
  });

  // ─── updateRecipe ────────────────────────────────────────────────────────────

  test('updateRecipe：PUT /plugins/mine/:id', () async {
    http.body = <String, dynamic>{};
    await ApiService().updateRecipe('u-abc12345', {
      'name': '改名', 'icon': {'glyph': '改', 'color': '#7C3AED'}, 'intro': '…', 'abilities': [],
    });
    expect(http.requests.single.method, 'PUT');
    expect(http.requests.single.path,   '/plugins/mine/u-abc12345');
  });

  test('updateRecipe 400 时抛 RecipeInvalidException', () async {
    http.statusOf = (_) => 400;
    http.body = {
      'message': '提示词太长',
      'issues':  [{'path': 'abilities.0.prompt', 'reason': '提示词要 1–500 个字符'}],
    };
    await expectLater(
      ApiService().updateRecipe('u-abc12345', {
        'name': 'x', 'icon': {'glyph': '测', 'color': '#7C3AED'}, 'intro': '', 'abilities': [],
      }),
      throwsA(isA<RecipeInvalidException>()
          .having((e) => e.issues.first.path, 'path', 'abilities.0.prompt')),
    );
  });

  // ─── deleteRecipe ────────────────────────────────────────────────────────────

  test('deleteRecipe：DELETE /plugins/mine/:id', () async {
    http.body = <String, dynamic>{};
    await ApiService().deleteRecipe('u-abc12345');
    expect(http.requests.single.method, 'DELETE');
    expect(http.requests.single.path,   '/plugins/mine/u-abc12345');
  });
}
