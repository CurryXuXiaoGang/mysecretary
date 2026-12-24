import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/models/chat_message.dart';
import 'package:mysecretary/models/recipe_draft.dart';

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

  // ─── PluginSummary mine / needsFix ──────────────────────────────────────────

  group('PluginSummary mine/needsFix', () {
    test('fromJson mine/needsFix 缺省 false（字段不存在时）', () {
      final s = PluginSummary.fromJson({
        'id': 'ai-news', 'name': '每日AI新闻', 'intro': '…',
        'icon': {'glyph': '📰', 'color': '#F59E0B'},
        'needsAccount': false, 'hasDailyCard': true, 'installed': false,
      });
      expect(s.mine, isFalse);
      expect(s.needsFix, isFalse);
    });

    test('fromJson mine/needsFix 显式 true', () {
      final s = PluginSummary.fromJson({
        'id': 'u-abc12345', 'name': '我的插件', 'intro': '…',
        'icon': {'glyph': '水', 'color': '#2563EB'},
        'needsAccount': false, 'hasDailyCard': false, 'installed': true,
        'mine': true, 'needsFix': true,
      });
      expect(s.mine, isTrue);
      expect(s.needsFix, isTrue);
    });

    test('copyWith 保留 mine/needsFix，只改 installed', () {
      final s = PluginSummary.fromJson({
        'id': 'u-abc12345', 'name': '我的插件', 'intro': '…',
        'icon': {'glyph': '水', 'color': '#2563EB'},
        'needsAccount': false, 'hasDailyCard': false, 'installed': false,
        'mine': true, 'needsFix': false,
      });
      final s2 = s.copyWith(installed: true);
      expect(s2.installed, isTrue);
      expect(s2.mine, isTrue);
      expect(s2.needsFix, isFalse);
      expect(s.installed, isFalse, reason: '原对象不变');
    });
  });

  // ─── RecipeDraft ─────────────────────────────────────────────────────────────

  group('RecipeDraft', () {
    test('fromJson 有记录本、两个本事、records_summary 卡片、记录页', () {
      final draft = RecipeDraft.fromJson({
        'name': '喝水记录',
        'icon': {'glyph': '水', 'color': '#2563EB'},
        'intro': '每天记一记',
        'record': {
          'fields': [
            {'key': 'f1', 'label': '杯数', 'type': 'number', 'unit': '杯'},
          ],
        },
        'abilities': [
          {'action': 'add_record',  'when': '用户说喝了水时', 'example': '刚喝了两杯水'},
          {'action': 'show_recent', 'when': '问最近', 'recentDays': 7},
        ],
        'daily': {'source': 'records_summary'},
        'page':  {'show':  'records'},
      });
      expect(draft.name,                      '喝水记录');
      expect(draft.glyph,                     '水');
      expect(draft.color,                     '#2563EB');
      expect(draft.hasRecord,                 isTrue);
      expect(draft.fields.length,             1);
      expect(draft.fields.first.label,        '杯数');
      expect(draft.fields.first.type,         RecipeFieldType.number);
      expect(draft.fields.first.unit,         '杯');
      expect(draft.abilities.length,          2);
      expect(draft.abilities.first.action,    RecipeAction.addRecord);
      expect(draft.abilities.first.example,   '刚喝了两杯水');
      expect(draft.abilities.last.recentDays, 7);
      expect(draft.daily,                     RecipeDailySource.recordsSummary);
      expect(draft.page,                      RecipePageShow.records);
    });

    test('fromJson 内容池每日卡片和内容池插件页', () {
      final draft = RecipeDraft.fromJson({
        'name': '每日一句', 'icon': {'glyph': '日', 'color': '#7C3AED'}, 'intro': '…',
        'abilities': [],
        'daily': {'source': 'pool', 'pool': ['第一句', '第二句'], 'order': 'random'},
        'page':  {'show': 'pool'},
      });
      expect(draft.daily,     RecipeDailySource.pool);
      expect(draft.pool,      ['第一句', '第二句']);
      expect(draft.poolOrder, 'random');
      expect(draft.page,      RecipePageShow.pool);
    });

    test('fromJson 缺省容错（最小输入）', () {
      final draft = RecipeDraft.fromJson({
        'name': '', 'icon': {'glyph': '', 'color': '#7C3AED'}, 'intro': '',
      });
      expect(draft.hasRecord, isFalse);
      expect(draft.fields,    isEmpty);
      expect(draft.abilities, isEmpty);
      expect(draft.daily,     RecipeDailySource.none);
      expect(draft.page,      RecipePageShow.none);
    });

    test('toJson 输出插件包形状（无 version/language，空例句不输出）', () {
      final draft = RecipeDraft.fromJson({
        'name': '喝水记录',
        'icon': {'glyph': '水', 'color': '#2563EB'},
        'intro': '每天记一记',
        'record': {'fields': [{'key': 'f1', 'label': '杯数', 'type': 'number', 'unit': '杯'}]},
        'abilities': [
          {'action': 'add_record', 'when': '用户说喝了水时'},  // 无 example
        ],
        'daily': {'source': 'records_summary'},
        'page':  {'show': 'records'},
      });
      final j = draft.toJson();
      expect(j['name'],                                          '喝水记录');
      expect((j['icon'] as Map)['glyph'],                        '水');
      expect(j.containsKey('record'),                            isTrue);
      expect((j['record'] as Map)['fields'],                     hasLength(1));
      expect((j['abilities'] as List).first['action'],           'add_record');
      expect((j['abilities'] as List).first.containsKey('example'), isFalse,
          reason: '空例句不输出');
      expect((j['daily'] as Map)['source'],                      'records_summary');
      expect((j['page'] as Map)['show'],                         'records');
      expect(j.containsKey('version'),                           isFalse);
      expect(j.containsKey('language'),                          isFalse);
    });

    test('toJson 字段：单位只跟数字字段走，选项只跟选项字段走，带着 key', () {
      final draft = RecipeDraft.fromJson({
        'name': '记录', 'icon': {'glyph': '记', 'color': '#2563EB'}, 'intro': '…',
        'record': {'fields': [
          {'key': 'f1', 'label': '杯数', 'type': 'number', 'unit': '杯'},
          {'key': 'f2', 'label': '餐次', 'type': 'choice', 'options': ['早', '晚']},
        ]},
        'abilities': [],
      });
      // 用户把"杯数"改成了文字、把"餐次"改成了是/否，旧的单位和选项还留在草稿里
      draft.fields[0].type = RecipeFieldType.text;
      draft.fields[1].type = RecipeFieldType.boolean;
      final fields = ((draft.toJson()['record'] as Map)['fields'] as List).cast<Map>();
      expect(fields[0], {'key': 'f1', 'label': '杯数', 'type': 'text'});
      expect(fields[1], {'key': 'f2', 'label': '餐次', 'type': 'boolean'});
    });

    test('toJson hasRecord=false 时不输出 record 键', () {
      final draft = RecipeDraft();
      final j = draft.toJson();
      expect(j.containsKey('record'), isFalse);
    });
  });

  // ─── BuilderInfo ─────────────────────────────────────────────────────────────

  group('BuilderInfo', () {
    test('fromJson 解析 canCreate、模板列表、颜色、限制', () {
      final info = BuilderInfo.fromJson({
        'canCreate': true,
        'templates': [
          {
            'id': 'checkin', 'title': '打卡本', 'description': '每天打个卡',
            'draft': {
              'name': '', 'icon': {'glyph': '', 'color': '#7C3AED'}, 'intro': '', 'abilities': [],
            },
          },
        ],
        'colors': ['#7C3AED', '#2563EB'],
        'limits': {'name': 12, 'fields': 6},
      });
      expect(info.canCreate,             isTrue);
      expect(info.templates.length,      1);
      expect(info.templates.first.id,    'checkin');
      expect(info.templates.first.title, '打卡本');
      expect(info.colors,                ['#7C3AED', '#2563EB']);
      expect(info.limits['name'],        12);
    });

    test('limits 值为 double 时解析为 int', () {
      final info = BuilderInfo.fromJson({
        'canCreate': true,
        'templates': [],
        'colors':    <String>[],
        'limits':    {'name': 12.0},
      });
      expect(info.limits['name'], 12);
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

  // ---- PluginCard 的复制内容 ----
  group('PluginCard 复制内容', () {
    test('fromJson 读 copy_text；没有这个字段时为 null', () {
      final withFull = PluginCard.fromJson({'title': '标题', 'copy_text': '全文'});
      final without = PluginCard.fromJson({'title': '标题'});
      expect(withFull.copyText, '全文');
      expect(without.copyText, isNull);
    });

    test('带全文时复制内容是全文，不是显示的标题和正文', () {
      final card = PluginCard.fromJson({'title': '标题', 'body': '前半截', 'copy_text': '前半截加后半截'});
      expect(card.copyContent, '前半截加后半截');
    });

    test('没有全文时是标题、正文、链接网址各占一行，不含附注、标签和链接的显示文字', () {
      final card = PluginCard.fromJson({
        'title': 'Claude 发布新模型',
        'body': '今天发布……',
        'meta': '09:30',
        'tags': ['AI'],
        'link': {'url': 'https://example.com/a', 'label': '查看原文'},
        'action': {'id': 'do'},
      });
      expect(card.copyContent, 'Claude 发布新模型\n今天发布……\nhttps://example.com/a');
    });

    test('没有的项直接跳过，不留空行', () {
      final card = PluginCard.fromJson({'body': '只有正文', 'link': {'url': 'https://example.com/a'}});
      expect(card.copyContent, '只有正文\nhttps://example.com/a');
    });

    test('空字符串的全文当作没有全文', () {
      final card = PluginCard.fromJson({'title': '标题', 'copy_text': ''});
      expect(card.copyContent, '标题');
    });

    test('只有附注和标签的卡片复制内容为空', () {
      final card = PluginCard.fromJson({'meta': '09:30', 'tags': ['AI']});
      expect(card.copyContent, isEmpty);
    });
  });
}
