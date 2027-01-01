import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/pages/plugins/widgets/plugin_block_view.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/l10n_host.dart';

void main() {
  testWidgets('标了收成两行的说明：点一下展开，再点收起', (tester) async {
    final block = PluginBlock.fromJson({
      'type': 'card_list',
      'items': [{'title': 't', 'body': '第一行\n\n第二行', 'clamp': true}],
    });
    await tester.pumpWidget(ProviderScope(
      child: testMaterialApp(theme: AppTheme.light, home: Scaffold(body: PluginBlocksView(blocks: [block], onAction: (_, {text}) async {}))),
    ));
    expect(tester.widget<Text>(find.text('第一行 第二行')).maxLines, 2);
    await tester.tap(find.text('第一行 第二行'));
    await tester.pump();
    expect(tester.widget<Text>(find.text('第一行\n\n第二行')).maxLines, isNull);
    await tester.tap(find.text('第一行\n\n第二行'));
    await tester.pump();
    expect(find.text('第一行 第二行'), findsOneWidget);
  });
}
