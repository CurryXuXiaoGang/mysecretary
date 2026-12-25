import 'dart:io';
import 'dart:ui' as ui;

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
  'owner_1', 'owner_2', 'owner_3', 'owner_4',
  'owner_5', 'owner_6', 'owner_7', 'owner_8',
  'owner_9', 'owner_10', 'owner_11', 'owner_12',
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

  group('用户头像列表', () {
    test('恰好 12 个，标识唯一，顺序固定，默认是第 1 个', () {
      expect(userAvatarOptions.map((d) => d.id).toList(), _expectedIds);
      expect(defaultUserAvatarId, 'owner_1');
    });

    test('每个头像的图片都打进了应用资源，也都在磁盘上', () async {
      for (final def in userAvatarOptions) {
        final data = await rootBundle.load(def.asset);
        expect(data.lengthInBytes, greaterThan(1000), reason: def.asset);
        expect(File(def.asset).existsSync(), isTrue, reason: def.asset);
      }
    });

    testWidgets('每张图的背景都是深色（左上角像素的相对亮度不超过 0.2）', (tester) async {
      await tester.runAsync(() async {
        for (final def in userAvatarOptions) {
          final data = await rootBundle.load(def.asset);
          final codec = await ui.instantiateImageCodec(data.buffer.asUint8List());
          final frame = await codec.getNextFrame();
          final bytes = (await frame.image.toByteData(format: ui.ImageByteFormat.rawRgba))!;
          final corner = Color.fromARGB(
              bytes.getUint8(3), bytes.getUint8(0), bytes.getUint8(1), bytes.getUint8(2));
          expect(corner.a, 1.0, reason: '${def.id} 左上角应是不透明的背景');
          expect(corner.computeLuminance(), lessThanOrEqualTo(0.2), reason: def.id);
        }
      });
    });
  });

  group('选择的保存', () {
    test('全新用户显示默认头像', () async {
      final c = await _container({});
      expect(c.read(avatarProvider).userId, 'owner_1');
    });

    test('读取账号上的标识', () async {
      final c = await _container({}, userAvatar: 'owner_9');
      expect(c.read(avatarProvider).userId, 'owner_9');
    });

    test('账号上是不认识的标识时回退默认', () async {
      final c = await _container({}, userAvatar: 'fox');
      expect(c.read(avatarProvider).userId, 'owner_1');
    });

    test('只有旧版的序号时显示默认头像', () async {
      final c = await _container({'user_avatar_index': 18});
      expect(c.read(avatarProvider).userId, 'owner_1');
    });

    test('选择后按用户缓存，重启后还在，不动秘书头像', () async {
      final c = await _container({'user_avatar_index': 18}, assistantAvatar: 'line_2');
      await c.read(avatarProvider.notifier).setUserAvatar('owner_9');
      await pumpEventQueue();
      expect(c.read(avatarProvider).userId, 'owner_9');
      expect(c.read(avatarProvider).aiId, 'line_2');

      final prefs = await SharedPreferences.getInstance();
      expect(prefs.getString('user_avatar_id:1'), 'owner_9');
      expect(prefs.getInt('user_avatar_index'), 18);

      final again = _loggedIn(userAvatar: 'owner_9');
      again.read(avatarProvider);
      await pumpEventQueue();
      expect(again.read(avatarProvider).userId, 'owner_9');
    });
  });

  group('显示', () {
    for (final size in [64.0, 32.0]) {
      testWidgets('用户头像在 ${size.toInt()}px 下显示圆形图片', (tester) async {
        SharedPreferences.setMockInitialValues({});
        await tester.pumpWidget(ProviderScope(
          child: testMaterialApp(
            theme: AppTheme.light,
            home: Scaffold(body: Center(child: UserAvatar(size: size))),
          ),
        ));
        await tester.pump();
        expect(find.byType(Image), findsOneWidget);
        expect(find.descendant(of: find.byType(UserAvatar), matching: find.byType(ClipOval)), findsOneWidget);
        expect(tester.getSize(find.byType(UserAvatar)), Size(size, size));
        expect(find.image(const AssetImage('assets/images/avatars/owner_1.png')), findsOneWidget);
        expect(tester.takeException(), isNull);
      });
    }

    testWidgets('更换用户头像后各处同时变化，秘书头像不变', (tester) async {
      SharedPreferences.setMockInitialValues({});
      late WidgetRef ref;
      await tester.pumpWidget(ProviderScope(
        child: testMaterialApp(
          theme: AppTheme.light,
          home: Scaffold(
            body: Consumer(builder: (context, r, _) {
              ref = r;
              return const Column(children: [
                UserAvatar(size: 64),
                UserAvatar(size: 32),
                AiAvatar(size: 32),
              ]);
            }),
          ),
        ),
      ));
      await tester.pump();
      expect(find.image(const AssetImage('assets/images/avatars/owner_1.png')), findsNWidgets(2));
      expect(find.image(const AssetImage('assets/images/avatars/suit_1.png')), findsOneWidget);

      await ref.read(avatarProvider.notifier).setUserAvatar('owner_9');
      await tester.pump();
      expect(find.image(const AssetImage('assets/images/avatars/owner_9.png')), findsNWidgets(2));
      expect(find.image(const AssetImage('assets/images/avatars/owner_1.png')), findsNothing);
      expect(find.image(const AssetImage('assets/images/avatars/suit_1.png')), findsOneWidget);
    });
  });

  group('选择器', () {
    Future<void> openPicker(WidgetTester tester, void Function(String?) onResult,
        {Locale locale = testZh, String current = 'owner_1'}) async {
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
                  onPressed: () async => onResult(await showUserAvatarPicker(ctx, current: current)),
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

    testWidgets('列出 12 个头像，每行 4 个，没有上传入口', (tester) async {
      await openPicker(tester, (_) {});
      expect(find.byType(Image), findsNWidgets(12));
      expect(find.byType(Icon), findsNothing);
      expect(find.byType(TextField), findsNothing);
      final grid = tester.widget<GridView>(find.byType(GridView));
      expect((grid.gridDelegate as SliverGridDelegateWithFixedCrossAxisCount).crossAxisCount, 4);
      expect(find.text(zhL10n.avatarPickUser), findsOneWidget);
      for (final def in userAvatarOptions) {
        expect(find.text(def.name(zhL10n)), findsOneWidget, reason: def.id);
      }
    });

    testWidgets('选中并确认返回所选标识', (tester) async {
      String? result;
      await openPicker(tester, (r) => result = r);
      await tester.tap(find.text('墨镜'));
      await tester.pump();
      await tester.tap(find.text(zhL10n.commonConfirm));
      await tester.pumpAndSettle();
      expect(result, 'owner_9');
    });

    testWidgets('选中后不确认就关闭，不返回任何选择', (tester) async {
      String? result = 'unchanged';
      await openPicker(tester, (r) => result = r);
      await tester.tap(find.text('墨镜'));
      await tester.pump();
      await tester.tapAt(const Offset(10, 10));
      await tester.pumpAndSettle();
      expect(result, isNull);
    });

    testWidgets('英文界面里名称没有汉字', (tester) async {
      await openPicker(tester, (_) {}, locale: testEn);
      expect(find.text('Sunglasses'), findsOneWidget);
      expectNoCjk(tester);
    });
  });
}
