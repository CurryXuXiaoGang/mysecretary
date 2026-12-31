import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeHttp http;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
    http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
  });

  // ─── getMarket ───────────────────────────────────────────────────────────────

  test('getMarket：GET /plugins/market，返回 MarketResponse', () async {
    http.body = {
      'items': [
        {
          'id': 'm-abc',
          'name': '每日AI新闻',
          'intro': '每天精选 AI 资讯',
          'icon': {'glyph': '📰', 'color': '#F59E0B'},
          'needsAccount': false,
          'hasDailyCard': false,
          'installed': false,
          'authorName': '张三',
        },
      ],
      'canReview': false,
      'pending': 0,
      'reports': 0,
    };
    final resp = await ApiService().getMarket();
    expect(http.requests.single.method, 'GET');
    expect(http.requests.single.path, '/plugins/market');
    expect(resp.items.length, 1);
    expect(resp.items.first.id, 'm-abc');
    expect(resp.items.first.authorName, '张三');
    expect(resp.canReview, isFalse);
    expect(resp.pending, 0);
  });

  test('getMarket：canReview=true + pending/reports 正确解析', () async {
    http.body = {'items': [], 'canReview': true, 'pending': 5, 'reports': 2};
    final resp = await ApiService().getMarket();
    expect(resp.canReview, isTrue);
    expect(resp.pending, 5);
    expect(resp.reports, 2);
  });

  // ─── getMyMarketStatus ────────────────────────────────────────────────────────

  test('getMyMarketStatus：GET /plugins/market/mine/:pluginId', () async {
    http.body = {
      'id': 'm-abc',
      'state': 'listed',
      'pending': false,
      'rejectReason': null,
      'blockReason': null,
      'authorName': '张三',
    };
    final status = await ApiService().getMyMarketStatus('u-abc');
    expect(http.requests.single.method, 'GET');
    expect(http.requests.single.path, '/plugins/market/mine/u-abc');
    expect(status.id, 'm-abc');
    expect(status.state, 'listed');
    expect(status.pending, isFalse);
    expect(status.authorName, '张三');
  });

  test('getMyMarketStatus：state=none 时 id=null 正确解析', () async {
    http.body = {'id': null, 'state': 'none', 'pending': false};
    final status = await ApiService().getMyMarketStatus('u-abc');
    expect(status.id, isNull);
    expect(status.state, 'none');
  });

  // ─── submitToMarket ───────────────────────────────────────────────────────────

  test('submitToMarket：PUT /plugins/market/mine/:pluginId/submission with authorName', () async {
    http.body = <String, dynamic>{};
    await ApiService().submitToMarket('u-abc', authorName: '张三');
    expect(http.requests.single.method, 'PUT');
    expect(http.requests.single.path, '/plugins/market/mine/u-abc/submission');
    expect((http.requests.single.data as Map)['authorName'], '张三');
  });

  // ─── withdrawFromMarket ───────────────────────────────────────────────────────

  test('withdrawFromMarket：DELETE /plugins/market/mine/:pluginId/submission', () async {
    http.body = <String, dynamic>{};
    await ApiService().withdrawFromMarket('u-abc');
    expect(http.requests.single.method, 'DELETE');
    expect(http.requests.single.path, '/plugins/market/mine/u-abc/submission');
  });

  // ─── unlistFromMarket ────────────────────────────────────────────────────────

  test('unlistFromMarket：DELETE /plugins/market/mine/:pluginId/listing', () async {
    http.body = <String, dynamic>{};
    await ApiService().unlistFromMarket('u-abc');
    expect(http.requests.single.method, 'DELETE');
    expect(http.requests.single.path, '/plugins/market/mine/u-abc/listing');
  });

  // ─── reportMarketPlugin ───────────────────────────────────────────────────────

  test('reportMarketPlugin：POST /plugins/market/:id/report with text', () async {
    http.body = <String, dynamic>{};
    await ApiService().reportMarketPlugin('m-abc', text: '这个插件有问题');
    expect(http.requests.single.method, 'POST');
    expect(http.requests.single.path, '/plugins/market/m-abc/report');
    expect((http.requests.single.data as Map)['text'], '这个插件有问题');
  });

  // ─── BuilderInfo.market ───────────────────────────────────────────────────────

  test('BuilderInfo.fromJson：market=true 解析正确', () async {
    http.body = {
      'canCreate': false,
      'purposes': [],
      'colors': [],
      'limits': {},
      'market': true,
    };
    final info = await ApiService().getPluginBuilder();
    expect(info.market, isTrue);
  });

  test('BuilderInfo.fromJson：market 字段缺失时默认 false', () async {
    http.body = {
      'canCreate': false,
      'purposes': [],
      'colors': [],
      'limits': {},
    };
    final info = await ApiService().getPluginBuilder();
    expect(info.market, isFalse);
  });

  // ─── PluginDetail.market ──────────────────────────────────────────────────────

  test('PluginDetail.fromJson：market 字段解析正确', () async {
    http.body = {
      'id': 'm-abc',
      'name': '每日AI新闻',
      'intro': '每天精选 AI 资讯',
      'icon': {'glyph': '📰', 'color': '#F59E0B'},
      'needsAccount': false,
      'hasDailyCard': false,
      'installed': false,
      'kind': 'plugin',
      'mine': false,
      'needsFix': false,
      'hasPlan': false,
      'description': '描述',
      'dataLocation': '数据位置',
      'willDo': [],
      'cannotDo': [],
      'market': {'authorName': '张三', 'state': 'listed', 'reason': null},
    };
    final detail = await ApiService().getPlugin('m-abc');
    expect(detail.market, isNotNull);
    expect(detail.market!.authorName, '张三');
    expect(detail.market!.state, 'listed');
    expect(detail.market!.reason, isNull);
  });

  test('PluginDetail.fromJson：market 字段为 null 时 detail.market=null', () async {
    http.body = {
      'id': 'u-abc',
      'name': '测试',
      'intro': '简介',
      'icon': {'glyph': '测', 'color': '#F59E0B'},
      'needsAccount': false,
      'hasDailyCard': false,
      'installed': false,
      'kind': 'plugin',
      'mine': true,
      'needsFix': false,
      'hasPlan': false,
      'description': '描述',
      'dataLocation': '位置',
      'willDo': [],
      'cannotDo': [],
    };
    final detail = await ApiService().getPlugin('u-abc');
    expect(detail.market, isNull);
  });

  // ─── PluginSummary.authorName ─────────────────────────────────────────────────

  test('PluginSummary.fromJson：authorName 解析正确', () async {
    http.body = [
      {
        'id': 'm-abc',
        'name': '每日AI新闻',
        'intro': '资讯',
        'icon': {'glyph': '📰', 'color': '#F59E0B'},
        'needsAccount': false,
        'hasDailyCard': false,
        'installed': false,
        'authorName': '张三',
      }
    ];
    final plugins = await ApiService().getPlugins();
    expect(plugins.single.authorName, '张三');
  });

  test('PluginSummary.fromJson：authorName 缺失时为 null', () async {
    http.body = [
      {
        'id': 'u-abc',
        'name': '测试',
        'intro': '简介',
        'icon': {'glyph': '测', 'color': '#F59E0B'},
        'needsAccount': false,
        'hasDailyCard': false,
        'installed': false,
      }
    ];
    final plugins = await ApiService().getPlugins();
    expect(plugins.single.authorName, isNull);
  });
}
