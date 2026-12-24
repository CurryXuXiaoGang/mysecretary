import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'support/builder_fixtures.dart';
import 'support/builder_host.dart';

void main() {
  group('第一步选用途', () {
    testWidgets('问"你想让它帮你做什么？"，四张卡写明名字和用起来的样子，没有"下一步"', (tester) async {
      await pumpBuilder(tester);
      expect(find.text('你想让它帮你做什么？'), findsOneWidget);
      expect(find.text('第 1 步'), findsOneWidget);
      for (final p in builderInfo().purposes) {
        expect(find.text(p.title), findsOneWidget);
        expect(find.text(p.description), findsOneWidget);
      }
      expect(find.text('下一步'), findsNothing);
    });

    testWidgets('Scenario 只问这一类需要的：点"帮我写东西"直接进第 2 步，一共 4 步', (tester) async {
      await pumpBuilder(tester);
      await tapText(tester, '帮我写东西');
      expect(find.text('2/4'), findsOneWidget);
      expect(find.text('帮我写东西'), findsOneWidget, reason: '标题换成这一类的名字');
      for (final progress in ['3/4', '4/4']) {
        await tapText(tester, '下一步');
        expect(find.text(progress), findsOneWidget);
      }
      expect(find.text('建好以后是这样'), findsOneWidget);
    });

    testWidgets('每一类的步数对得上：记东西 5 步，每天给我一条 4 步，先存着 3 步', (tester) async {
      await pumpBuilder(tester);
      for (final (title, progress) in [('记东西，回头看', '2/5'), ('每天给我一条', '2/4'), ('先存着，回头再安排', '2/3')]) {
        await tapText(tester, title);
        expect(find.text(progress), findsOneWidget);
        await tapText(tester, '上一步');
      }
    });

    testWidgets('Scenario App 不认识的用途：只显示认识的，不报错', (tester) async {
      final json = builderJson();
      (json['purposes'] as List).insert(0, {'id': 'remind', 'title': '定时提醒', 'when': '以后才有'});
      await pumpBuilder(tester, builder: json);
      expect(find.text('定时提醒'), findsNothing);
      expect(find.text('记东西，回头看'), findsOneWidget);
    });

    testWidgets('不能新建时不显示用途', (tester) async {
      await pumpBuilder(tester, builder: {...builderJson(), 'canCreate': false});
      expect(find.text('记东西，回头看'), findsNothing);
      expect(find.text('你还不能新建插件'), findsOneWidget);
    });

    testWidgets('英文界面用英文', (tester) async {
      await pumpBuilder(tester, language: 'en');
      expect(find.text('What should it do for you?'), findsOneWidget);
      await tapText(tester, 'Keep a log');
      expect(find.text('2/5'), findsOneWidget);
    });
  });

  group('返回', () {
    testWidgets('左上角返回和系统返回都等同于"上一步"；在第一步才离开', (tester) async {
      await pumpBuilder(tester);
      await tapText(tester, '记东西，回头看');
      await tapText(tester, '下一步');
      expect(find.text('3/5'), findsOneWidget);
      await tester.tap(find.byType(BackButton));
      await tester.pumpAndSettle();
      expect(find.text('2/5'), findsOneWidget);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.text('你想让它帮你做什么？'), findsOneWidget);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.text('OPEN'), findsOneWidget, reason: '第一步再返回就离开这一页');
    });
  });

  group('每一步当场检查', () {
    testWidgets('没填好时"下一步"点不了，按钮上方写还差什么', (tester) async {
      await pumpBuilder(tester);
      await tapText(tester, '每天给我一条');
      expect(enabled(tester, '下一步'), isTrue);
      expect(find.textContaining('还差'), findsNothing);
      await tapText(tester, '下一步');
      expect(find.text('3/4'), findsOneWidget);
      expect(enabled(tester, '下一步'), isFalse);
      expect(find.text('还差：至少写一条内容'), findsOneWidget);
    });
  });
}
