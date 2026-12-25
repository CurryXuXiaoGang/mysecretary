import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:mysecretary/widgets/avatar_widget.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

const _expectedIds = [
  'suit_1', 'suit_2', 'suit_3', 'suit_4', 'suit_5', 'suit_6', 'suit_7', 'suit_8',
  'line_1', 'line_2', 'line_3', 'line_4',
  'neutral_1', 'neutral_2', 'neutral_3', 'brand',
  'icon_briefcase', 'icon_clock', 'icon_pen', 'icon_laptop',
];

ProviderContainer _loggedIn({String? assistantAvatar, String? userAvatar}) {
  final c = ProviderContainer(overrides: [
    authProvider.overrideWith((ref) => LoggedInAuth()
      ..avatarSaved(testUser.id, assistantAvatar: assistantAvatar, userAvatar: userAvatar)),
  ]);
  addTearDown(c.dispose);
  return c;
}

Future<ProviderContainer> _container(Map<String, Object> prefs,
    {String? assistantAvatar, String? userAvatar}) async {
  SharedPreferences.setMockInitialValues(prefs);
  ApiService().init(httpClientAdapter: FakeHttp());
  final c = _loggedIn(assistantAvatar: assistantAvatar, userAvatar: userAvatar);
  c.read(avatarProvider);
  await pumpEventQueue();
  return c;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('秘书头像列表', () {
    test('恰好 20 个，标识唯一，顺序固定，默认是第 1 个', () {
      expect(aiAvatarOptions.map((d) => d.id).toList(), _expectedIds);
      expect(defaultAiAvatarId, 'suit_1');
    });

    test('每个头像的图片都打进了应用资源，也都在磁盘上', () async {
      for (final def in aiAvatarOptions) {
        final data = await rootBundle.load(def.asset);
        expect(data.lengthInBytes, greaterThan(1000), reason: def.asset);
        expect(File(def.asset).existsSync(), isTrue, reason: def.asset);
      }
    });
  });

  group('选择的保存', () {
    test('全新用户显示默认头像', () async {
      final c = await _container({});
      expect(c.read(avatarProvider).aiId, 'suit_1');
    });

    test('读取账号上的标识', () async {
      final c = await _container({}, assistantAvatar: 'line_2');
      expect(c.read(avatarProvider).aiId, 'line_2');
    });

    test('账号上是不认识的标识时回退默认', () async {
      final c = await _container({}, assistantAvatar: 'rocket');
      expect(c.read(avatarProvider).aiId, 'suit_1');
    });

    test('只有旧版的序号时显示默认头像', () async {
      final c = await _container({'ai_avatar_index': 6});
      expect(c.read(avatarProvider).aiId, 'suit_1');
    });

    test('选择后按用户缓存，重启后还在，不动用户头像', () async {
      final c = await _container({'ai_avatar_index': 6}, userAvatar: 'owner_5');
      await c.read(avatarProvider.notifier).setAiAvatar('icon_pen');
      await pumpEventQueue();
      expect(c.read(avatarProvider).aiId, 'icon_pen');
      expect(c.read(avatarProvider).userId, 'owner_5');

      final prefs = await SharedPreferences.getInstance();
      expect(prefs.getString('assistant_avatar_id:1'), 'icon_pen');
      expect(prefs.getInt('ai_avatar_index'), 6);

      final again = _loggedIn(assistantAvatar: 'icon_pen');
      again.read(avatarProvider);
      await pumpEventQueue();
      expect(again.read(avatarProvider).aiId, 'icon_pen');
    });
  });

  group('显示', () {
    for (final size in [80.0, 36.0, 32.0]) {
      testWidgets('秘书头像在 ${size.toInt()}px 下显示图片', (tester) async {
        SharedPreferences.setMockInitialValues({});
        await tester.pumpWidget(ProviderScope(
          child: testMaterialApp(
            theme: AppTheme.light,
            home: Scaffold(body: Center(child: AiAvatar(size: size))),
          ),
        ));
        await tester.pump();
        expect(find.byType(Image), findsOneWidget);
        expect(tester.getSize(find.byType(AiAvatar)), Size(size, size));
        expect(find.image(const AssetImage('assets/images/avatars/suit_1.png')), findsOneWidget);
        expect(tester.takeException(), isNull);
      });
    }

    testWidgets('更换秘书头像后各处同时变化，用户头像不变', (tester) async {
      SharedPreferences.setMockInitialValues({});
      late WidgetRef ref;
      await tester.pumpWidget(ProviderScope(
        child: testMaterialApp(
          theme: AppTheme.light,
          home: Scaffold(
            body: Consumer(builder: (context, r, _) {
              ref = r;
              return const Column(children: [
                AiAvatar(size: 80),
                AiAvatar(size: 36),
                AiAvatar(size: 32),
                UserAvatar(size: 32),
              ]);
            }),
          ),
        ),
      ));
      await tester.pump();
      expect(find.image(const AssetImage('assets/images/avatars/suit_1.png')), findsNWidgets(3));
      expect(find.image(const AssetImage('assets/images/avatars/owner_1.png')), findsOneWidget);

      await ref.read(avatarProvider.notifier).setAiAvatar('icon_pen');
      await tester.pump();
      expect(find.image(const AssetImage('assets/images/avatars/icon_pen.png')), findsNWidgets(3));
      expect(find.image(const AssetImage('assets/images/avatars/suit_1.png')), findsNothing);
      expect(find.image(const AssetImage('assets/images/avatars/owner_1.png')), findsOneWidget);
    });
  });

  group('选择器', () {
    Future<void> openPicker(WidgetTester tester, void Function(String?) onResult,
        {Locale locale = testZh, String current = 'suit_1'}) async {
      tester.view.physicalSize = const Size(400, 2400);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      SharedPreferences.setMockInitialValues({});
      await tester.pumpWidget(ProviderScope(
        child: testMaterialApp(
          theme: AppTheme.light,
          locale: locale,
          home: Builder(
            builder: (ctx) => Scaffold(
              body: Center(
                child: ElevatedButton(
                  onPressed: () async => onResult(await showAiAvatarPicker(ctx, current: current)),
                  child: const Text('open'),
                ),
              ),
            ),
          ),
        ),
      ));
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();
    }

    testWidgets('列出 20 个头像，没有上传入口', (tester) async {
      await openPicker(tester, (_) {});
      expect(find.byType(Image), findsNWidgets(20));
      expect(find.byType(Icon), findsNothing);
      expect(find.byType(TextField), findsNothing);
      for (final def in aiAvatarOptions) {
        expect(find.text(def.name(zhL10n)), findsOneWidget, reason: def.id);
      }
    });

    testWidgets('选中并确认返回所选标识', (tester) async {
      String? result;
      await openPicker(tester, (r) => result = r);
      await tester.tap(find.text('公文包'));
      await tester.pump();
      await tester.tap(find.text(zhL10n.commonConfirm));
      await tester.pumpAndSettle();
      expect(result, 'icon_briefcase');
    });

    testWidgets('选中后不确认就关闭，不返回任何选择', (tester) async {
      String? result = 'unchanged';
      await openPicker(tester, (r) => result = r);
      await tester.tap(find.text('公文包'));
      await tester.pump();
      await tester.tapAt(const Offset(10, 10));
      await tester.pumpAndSettle();
      expect(result, isNull);
    });

    testWidgets('英文界面里名称没有汉字', (tester) async {
      await openPicker(tester, (_) {}, locale: testEn);
      expect(find.text('Briefcase'), findsOneWidget);
      expectNoCjk(tester);
    });
  });
}
