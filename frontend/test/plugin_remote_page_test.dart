import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/pages/plugins/plugin_remote_page.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

const _tools = [
  {'name': 'search_notes', 'description': '按关键词找笔记', 'readOnly': true},
  {'name': 'create_note', 'description': '新建一条笔记', 'readOnly': false},
  {'name': 'extra_1', 'description': '', 'readOnly': true},
  {'name': 'extra_2', 'description': '', 'readOnly': true},
  {'name': 'extra_3', 'description': '', 'readOnly': true},
  {'name': 'extra_4', 'description': '', 'readOnly': true},
];

void main() {
  late FakeHttp http;
  var canRemote = true;

  setUp(() {
    TestWidgetsFlutterBinding.ensureInitialized();
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({'access_token': 't'});
    canRemote = true;
    http = FakeHttp()
      ..bodyOf = (o) => switch (o.path) {
            '/plugins/builder' => {'canCreate': true, 'canRemote': canRemote, 'purposes': [], 'colors': ['#2563EB'], 'limits': {}},
            '/plugins/remote/tools' => {'tools': _tools},
            '/plugins/remote/try' => {
                'card': {'blocks': [{'type': 'text', 'text': '找到周会纪要'}]}
              },
            '/plugins/remote' => {'id': 'r-abc'},
            _ => [],
          };
    ApiService().init(httpClientAdapter: http);
  });

  Future<void> open(WidgetTester tester) async {
    // 整页很长，给一块够高的屏幕，免得每一步都要滚
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final router = GoRouter(initialLocation: '/plugins/new?remote=1', routes: [
      GoRoute(path: '/plugins/new', builder: (_, __) => const PluginRemotePage()),
      GoRoute(path: '/plugins/:id', builder: (_, s) => Text('detail ${s.pathParameters['id']}')),
    ]);
    await tester.pumpWidget(ProviderScope(child: testMaterialAppRouter(routerConfig: router, theme: AppTheme.light)));
    await tester.pumpAndSettle();
  }

  Future<void> fill(WidgetTester tester, String label, String value) async {
    await tester.enterText(find.widgetWithText(TextField, label), value);
    await tester.pump();
  }

  Future<void> press(WidgetTester tester, Finder finder) async {
    await tester.ensureVisible(finder);
    await tester.tap(finder);
    await tester.pumpAndSettle();
  }

  Future<void> list(WidgetTester tester) async {
    await fill(tester, zhL10n.remoteUrl, 'https://notes.example.com/mcp');
    await press(tester, find.text(zhL10n.remoteAuthBearer));
    await fill(tester, zhL10n.remoteKey, 'sk-1');
    await press(tester, find.widgetWithText(OutlinedButton, zhL10n.remoteList));
  }

  List<Object?> sent(String path) => [for (final r in http.requests) if (r.path == path) r.data];

  testWidgets('列功能、勾选、起名、试一次、保存', (tester) async {
    await open(tester);
    await list(tester);
    expect(sent('/plugins/remote/tools'), [
      {'url': 'https://notes.example.com/mcp', 'auth': {'type': 'bearer'}, 'key': 'sk-1'}
    ]);
    expect(find.text('按关键词找笔记'), findsOneWidget);
    expect(find.text(zhL10n.remoteWrites), findsOneWidget);
    final save = find.widgetWithText(FilledButton, zhL10n.remoteSave);
    expect(tester.widget<FilledButton>(save).onPressed, isNull);

    await press(tester, find.text('search_notes'));
    await fill(tester, zhL10n.remoteName, '我的笔记');
    await fill(tester, zhL10n.remoteGlyph, '记');
    await fill(tester, zhL10n.remoteTry, '找周会纪要');
    await press(tester, find.widgetWithText(OutlinedButton, zhL10n.remoteTry));
    const draft = {
      'name': '我的笔记', 'glyph': '记', 'color': '#2563EB', 'url': 'https://notes.example.com/mcp',
      'auth': {'type': 'bearer'}, 'tools': ['search_notes'],
    };
    expect(sent('/plugins/remote/try'), [{'draft': draft, 'key': 'sk-1', 'message': '找周会纪要'}]);
    expect(find.text('找到周会纪要'), findsOneWidget);

    await press(tester, save);
    expect(sent('/plugins/remote'), [{'draft': draft, 'key': 'sk-1'}]);
    expect(find.text('detail r-abc'), findsOneWidget);
  });

  testWidgets('中文界面图标字收字母数字，小写变大写', (tester) async {
    await open(tester);
    await list(tester);
    await press(tester, find.text('search_notes'));
    await fill(tester, zhL10n.remoteName, 'Exa');
    for (final (typed, glyph) in [('e', 'E'), ('ex1', 'EX'), ('E1', 'E1'), ('搜', '搜'), ('我的', '的')]) {
      await fill(tester, zhL10n.remoteGlyph, typed);
      expect(tester.widget<TextField>(find.widgetWithText(TextField, zhL10n.remoteGlyph)).controller!.text, glyph, reason: typed);
    }
  });

  testWidgets('功能说明收成两行，点一下看全，不会顺带勾上；图标框下面写着规则', (tester) async {
    await open(tester);
    await list(tester);
    Text about() => tester.widget<Text>(find.text('按关键词找笔记'));
    expect(about().maxLines, 2);
    await press(tester, find.text('按关键词找笔记'));
    expect(about().maxLines, isNull);
    final tile = tester.widget<CheckboxListTile>(find.ancestor(of: find.text('search_notes'), matching: find.byType(CheckboxListTile)));
    expect(tile.value, isFalse);
    expect(find.text(zhL10n.glyphRule), findsOneWidget);
  });

  testWidgets('最多选 5 个；改了地址列出来的作废', (tester) async {
    await open(tester);
    await list(tester);
    for (final name in ['search_notes', 'create_note', 'extra_1', 'extra_2', 'extra_3']) {
      await press(tester, find.text(name));
    }
    final last = tester.widget<CheckboxListTile>(find.ancestor(of: find.text('extra_4'), matching: find.byType(CheckboxListTile)));
    expect(last.onChanged, isNull);
    await fill(tester, zhL10n.remoteUrl, 'https://other.example.com/mcp');
    expect(find.byType(CheckboxListTile), findsNothing);
  });

  testWidgets('网址里的密钥：问号提示，参数名一起发；没标只读的能标成只是查', (tester) async {
    final ok = http.bodyOf!;
    http.bodyOf = (o) => o.path == '/plugins/remote/tools'
        ? {'tools': [{'name': 'open_note', 'description': '打开', 'readOnly': false, 'canMark': true}]}
        : ok(o);
    await open(tester);
    await fill(tester, zhL10n.remoteUrl, 'https://mcp.amap.com/mcp?key=abc');
    expect(find.text(zhL10n.remoteUrlQuery), findsOneWidget);
    await fill(tester, zhL10n.remoteUrl, 'https://mcp.amap.com/mcp');
    await press(tester, find.text(zhL10n.remoteAuthQuery));
    await fill(tester, zhL10n.remoteParam, 'key');
    await fill(tester, zhL10n.remoteKey, 'sk-1');
    await press(tester, find.widgetWithText(OutlinedButton, zhL10n.remoteList));
    await press(tester, find.text('open_note'));
    await press(tester, find.text(zhL10n.remoteMark));
    await fill(tester, zhL10n.remoteName, '地图');
    await fill(tester, zhL10n.remoteGlyph, '图');
    await press(tester, find.widgetWithText(FilledButton, zhL10n.remoteSave));
    expect(sent('/plugins/remote'), [
      {
        'key': 'sk-1',
        'draft': {
          'name': '地图', 'glyph': '图', 'color': '#2563EB', 'url': 'https://mcp.amap.com/mcp',
          'auth': {'type': 'query', 'param': 'key'}, 'tools': ['open_note'], 'readOnlyTools': ['open_note'],
        }
      }
    ]);
  });

  testWidgets('对方不认密钥：显示服务端说的话', (tester) async {
    await open(tester);
    http.statusOf = (o) => o.path == '/plugins/remote/tools' ? 400 : 200;
    final ok = http.bodyOf!;
    http.bodyOf = (o) => o.path == '/plugins/remote/tools' ? {'message': '对方不认这个密钥'} : ok(o);
    await list(tester);
    expect(find.text('对方不认这个密钥'), findsOneWidget);
  });

  testWidgets('不在名单：说明还不能用', (tester) async {
    canRemote = false;
    await open(tester);
    expect(find.text(zhL10n.remoteNotAllowed), findsOneWidget);
    expect(find.byType(TextField), findsNothing);
  });
}
