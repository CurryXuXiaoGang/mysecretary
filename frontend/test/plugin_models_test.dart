import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/models/chat_message.dart';

void main() {
  // ---- PluginIcon ----
  group('PluginIcon', () {
    test('fromJson 解析字形和颜色', () {
      final icon = PluginIcon.fromJson({'glyph': '📰', 'color': '#F59E0B'});
      expect(icon.glyph, '📰');
      expect(icon.color, '#F59E0B');
    });

    test('colorValue 把 #RRGGBB 解析成 Flutter Color', () {
      final icon = PluginIcon.fromJson({'glyph': '📰', 'color': '#F59E0B'});
      expect(icon.colorValue.value, 0xFFF59E0B);
    });
  });

  // ---- PluginSummary ----
  group('PluginSummary', () {
    final json = {
      'id': 'ai-news',
      'name': '每日AI新闻',
      'intro': '每天为你挑几条 AI 新闻',
      'icon': {'glyph': '📰', 'color': '#F59E0B'},
      'needsAccount': false,
      'hasDailyCard': true,
      'installed': false,
    };

    test('fromJson 正确解析所有字段', () {
      final s = PluginSummary.fromJson(json);
      expect(s.id, 'ai-news');
      expect(s.name, '每日AI新闻');
      expect(s.intro, '每天为你挑几条 AI 新闻');
      expect(s.needsAccount, isFalse);
      expect(s.hasDailyCard, isTrue);
      expect(s.installed, isFalse);
    });

    test('copyWith 只改 installed，其他字段不变', () {
      final s = PluginSummary.fromJson(json);
      final s2 = s.copyWith(installed: true);
      expect(s2.installed, isTrue);
      expect(s2.id, 'ai-news');
      expect(s2.name, '每日AI新闻');
      expect(s2.hasDailyCard, isTrue);
      expect(s.installed, isFalse, reason: '原对象不变');
    });
  });

  // ---- PluginDetail ----
  group('PluginDetail', () {
    test('fromJson 从扁平 JSON 解析（summary + 额外字段）', () {
      final detail = PluginDetail.fromJson({
        'id': 'ai-news',
        'name': '每日AI新闻',
        'intro': '每天为你挑几条 AI 新闻',
        'icon': {'glyph': '📰', 'color': '#F59E0B'},
        'needsAccount': false,
        'hasDailyCard': true,
        'installed': true,
        'description': '详细说明',
        'dataLocation': '存在我们的服务器',
        'willDo': ['挑选新闻', '扣点'],
        'cannotDo': ['读取你的日程'],
      });
      expect(detail.summary.id, 'ai-news');
      expect(detail.description, '详细说明');
      expect(detail.dataLocation, '存在我们的服务器');
      expect(detail.willDo, ['挑选新闻', '扣点']);
      expect(detail.cannotDo, ['读取你的日程']);
    });
  });

  // ---- PluginBlock sealed class ----
  group('PluginBlock.fromJson', () {
    test('section', () {
      final b = PluginBlock.fromJson({'type': 'section', 'title': '分组标题'});
      expect(b, isA<SectionBlock>());
      expect((b as SectionBlock).title, '分组标题');
    });

    test('text', () {
      final b = PluginBlock.fromJson({'type': 'text', 'text': '一段文字'});
      expect(b, isA<TextBlock>());
      expect((b as TextBlock).text, '一段文字');
    });

    test('card_list 包含卡片', () {
      final b = PluginBlock.fromJson({
        'type': 'card_list',
        'items': [
          {'title': '文章标题', 'body': '摘要', 'meta': '来源'},
        ],
      });
      expect(b, isA<CardListBlock>());
      final list = (b as CardListBlock).items;
      expect(list.length, 1);
      expect(list.first.title, '文章标题');
      expect(list.first.body, '摘要');
      expect(list.first.meta, '来源');
    });

    test('card_list 卡片含外部链接', () {
      final b = PluginBlock.fromJson({
        'type': 'card_list',
        'items': [
          {
            'title': '文章',
            'link': {'url': 'https://example.com', 'label': '原文'},
          },
        ],
      });
      final card = (b as CardListBlock).items.first;
      expect(card.link?.url, 'https://example.com');
      expect(card.link?.label, '原文');
    });

    test('buttons：style primary → primary=true，secondary → primary=false', () {
      final b = PluginBlock.fromJson({
        'type': 'buttons',
        'buttons': [
          {'label': '生成', 'style': 'primary', 'action': {'id': 'do_gen'}},
          {'label': '取消', 'style': 'secondary', 'action': {'id': 'cancel'}},
        ],
      });
      expect(b, isA<ButtonsBlock>());
      final btns = (b as ButtonsBlock).buttons;
      expect(btns[0].primary, isTrue);
      expect(btns[0].label, '生成');
      expect(btns[1].primary, isFalse);
    });

    test('search', () {
      final b = PluginBlock.fromJson({
        'type': 'search',
        'placeholder': '搜索...',
        'value': '当前词',
        'action': {'id': 'do_search'},
      });
      expect(b, isA<SearchBlock>());
      expect((b as SearchBlock).placeholder, '搜索...');
      expect(b.value, '当前词');
      expect(b.action.id, 'do_search');
    });

    test('input', () {
      final b = PluginBlock.fromJson({
        'type': 'input',
        'placeholder': '输入...',
        'multiline': true,
        'submitLabel': '提交',
        'action': {'id': 'do_submit'},
      });
      expect(b, isA<InputBlock>());
      expect((b as InputBlock).multiline, isTrue);
      expect(b.submitLabel, '提交');
    });

    test('empty', () {
      final b = PluginBlock.fromJson({'type': 'empty', 'title': '没有内容', 'body': '稍后再试'});
      expect(b, isA<EmptyBlock>());
      expect((b as EmptyBlock).title, '没有内容');
      expect(b.body, '稍后再试');
    });

    test('notice warning=true 当 tone=warning', () {
      final b = PluginBlock.fromJson({'type': 'notice', 'tone': 'warning', 'text': '警告'});
      expect(b, isA<NoticeBlock>());
      expect((b as NoticeBlock).warning, isTrue);
      expect(b.text, '警告');
    });

    test('notice warning=false 当 tone=info', () {
      final b = PluginBlock.fromJson({'type': 'notice', 'tone': 'info', 'text': '提示'});
      expect((b as NoticeBlock).warning, isFalse);
    });

    test('不认识的积木类型：返回 UnsupportedBlock，不抛错', () {
      final b = PluginBlock.fromJson({'type': 'fancy_widget', 'data': 'x'});
      expect(b, isA<UnsupportedBlock>());
      expect((b as UnsupportedBlock).type, 'fancy_widget');
    });
  });

  // ---- PluginAction.isAppAction ----
  group('PluginAction', () {
    test('isAppAction：app: 开头为 true', () {
      expect(PluginAction.fromJson({'id': 'app:open_detail'}).isAppAction, isTrue);
    });

    test('isAppAction：普通动作为 false', () {
      expect(PluginAction.fromJson({'id': 'do_generate'}).isAppAction, isFalse);
    });

    test('fromJson 解析 payload', () {
      final a = PluginAction.fromJson({'id': 'do_x', 'payload': {'key': 'val'}});
      expect(a.payload, {'key': 'val'});
    });
  });

  // ---- PluginPageSpec ----
  group('PluginPageSpec', () {
    test('fromJson 解析标题和积木列表', () {
      final spec = PluginPageSpec.fromJson({
        'title': '每日AI新闻',
        'blocks': [
          {'type': 'section', 'title': '今日推荐'},
          {'type': 'text', 'text': '摘要'},
        ],
      });
      expect(spec.title, '每日AI新闻');
      expect(spec.blocks.length, 2);
      expect(spec.blocks[0], isA<SectionBlock>());
      expect(spec.blocks[1], isA<TextBlock>());
    });
  });

  // ---- PluginCardRecord ----
  group('PluginCardRecord', () {
    test('fromJson 解析 pluginId、pluginName 和 card', () {
      final rec = PluginCardRecord.fromJson({
        'pluginId': 'ai-news',
        'pluginName': '每日AI新闻',
        'card': {
          'title': '今日 AI 新闻',
          'blocks': [
            {'type': 'text', 'text': '今天有几条重要新闻'},
          ],
        },
      });
      expect(rec.pluginId, 'ai-news');
      expect(rec.pluginName, '每日AI新闻');
      expect(rec.card.title, '今日 AI 新闻');
      expect(rec.card.blocks.length, 1);
      expect(rec.card.blocks.first, isA<TextBlock>());
    });
  });

  // ---- PluginActionResult ----
  group('PluginActionResult', () {
    test('fromJson 解析 page 和 toast', () {
      final res = PluginActionResult.fromJson({
        'page': {'title': '新页', 'blocks': []},
        'toast': '操作成功',
      });
      expect(res.page?.title, '新页');
      expect(res.toast, '操作成功');
    });

    test('fromJson page 为 null 时不报错', () {
      final res = PluginActionResult.fromJson({'toast': '仅提示'});
      expect(res.page, isNull);
      expect(res.toast, '仅提示');
    });
  });

  // ---- ChatMessage 新字段 ----
  group('ChatMessage 新字段', () {
    final baseJson = {
      'id': 'm1',
      'userId': 'u1',
      'role': 1,
      'content': '你好',
      'inputType': 1,
      'isProactiveGreeting': false,
      'countedInQuota': false,
      'createdAt': '2026-12-20T10:00:00.000Z',
    };

    test('老格式消息没有 pluginCards：pluginCards 为 null，isPluginDailyCard 为 false', () {
      final msg = ChatMessage.fromJson(baseJson);
      expect(msg.pluginCards, isNull);
      expect(msg.isPluginDailyCard, isFalse);
    });

    test('新格式消息带 pluginCards：正确解析成列表', () {
      final msg = ChatMessage.fromJson({
        ...baseJson,
        'role': 2,
        'pluginCards': [
          {
            'pluginId': 'ai-news',
            'pluginName': '每日AI新闻',
            'card': {
              'title': '今日 AI 新闻',
              'blocks': [
                {'type': 'text', 'text': '今天有新闻'},
              ],
            },
          },
        ],
      });
      expect(msg.pluginCards, isNotNull);
      expect(msg.pluginCards!.length, 1);
      expect(msg.pluginCards!.first.pluginId, 'ai-news');
    });

    test('copyWith 保留 pluginCards 和 isPluginDailyCard', () {
      final msg = ChatMessage.fromJson({
        ...baseJson,
        'role': 2,
        'pluginCards': [
          {
            'pluginId': 'ai-news',
            'pluginName': '每日AI新闻',
            'card': {'title': '今日 AI 新闻', 'blocks': []},
          },
        ],
      });
      final updated = msg.copyWith(content: '新内容');
      expect(updated.content, '新内容');
      expect(updated.pluginCards, isNotNull);
      expect(updated.pluginCards!.first.pluginId, 'ai-news');
      expect(updated.isPluginDailyCard, isFalse);
    });
  });
}
