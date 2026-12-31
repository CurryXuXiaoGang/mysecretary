import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/models/chat_message.dart';
import 'package:mysecretary/models/recipe_draft.dart';
import 'package:mysecretary/models/recipe_plan_draft.dart';
import 'support/builder_fixtures.dart';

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

    test('fromJson 解析到点提醒；没设的、旧后端没给的都是 null', () {
      final r = PluginSummary.fromJson({
        ...json,
        'reminder': {'times': ['10:00', '15:00'], 'days': [1, 2, 3, 4, 5], 'text': '起来走走', 'schedule': '工作日 10:00、15:00'},
      }).reminder!;
      expect([r.times, r.days, r.text, r.schedule], [['10:00', '15:00'], [1, 2, 3, 4, 5], '起来走走', '工作日 10:00、15:00']);
      expect(PluginSummary.fromJson({...json, 'reminder': null}).reminder, isNull);
      expect(PluginSummary.fromJson(json).reminder, isNull);
      expect(PluginSummary.fromJson({...json, 'reminder': {'times': ['08:00'], 'days': [1], 'text': '喝水', 'schedule': '周一 08:00'}})
          .copyWith(installed: true).reminder?.text, '喝水');
    });

    test('fromJson 解析有没有练习计划，copyWith 不丢；旧后端没给的是没有', () {
      expect(PluginSummary.fromJson({...json, 'hasPlan': true}).copyWith(installed: true).hasPlan, isTrue);
      expect(PluginSummary.fromJson(json).hasPlan, isFalse);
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

    test('chart：折线、柱子、格子都认得，数和文字照服务端给的', () {
      final line = PluginBlock.fromJson({
        'type': 'chart', 'kind': 'line', 'title': '体重', 'value': '62.4', 'suffix': '公斤', 'unit': '公斤',
        'note': '12-24，比 11-26 少了 1.6 公斤', 'from': '2026-11-26', 'to': '2026-12-25', 'ticks': [62, 62.5, 63],
        'points': [{'day': '2026-11-26', 'value': 64}, {'day': '2026-12-24', 'value': 62.4}],
      }) as ChartBlock;
      expect(line.kind, ChartKind.line);
      expect([line.title, line.value, line.suffix, line.unit, line.note], ['体重', '62.4', '公斤', '公斤', '12-24，比 11-26 少了 1.6 公斤']);
      expect([line.from, line.to], [DateTime.utc(2026, 11, 26), DateTime.utc(2026, 12, 25)]);
      expect(line.ticks, [62.0, 62.5, 63.0]);
      expect(line.points, {DateTime.utc(2026, 11, 26): 64.0, DateTime.utc(2026, 12, 24): 62.4});
      expect(line.days, 30);
      expect(line.points[line.dayAt(28)], 62.4, reason: '按第几天算出来的日期查得到数');
      expect(line.copyText, '体重\n62.4 公斤\n12-24，比 11-26 少了 1.6 公斤');
      for (final (name, kind) in [('bar', ChartKind.bar), ('month', ChartKind.month)]) {
        final chart = PluginBlock.fromJson({
          'type': 'chart', 'kind': name, 'value': '3', 'from': '2026-12-25', 'to': '2026-12-25', 'points': [], if (name == 'bar') 'ticks': [0, 1],
        });
        expect((chart as ChartBlock).kind, kind);
      }
    });

    test('chart 缺了名字、小字、单位、说明、刻度也不报错，复制时跳过没有的', () {
      final chart = PluginBlock.fromJson({
        'type': 'chart', 'kind': 'month', 'value': '3', 'from': '2026-11-23', 'to': '2026-12-25', 'points': [{'day': '2026-12-24', 'value': 1}],
      }) as ChartBlock;
      expect([chart.title, chart.suffix, chart.unit, chart.note], everyElement(isNull));
      expect(chart.ticks, isEmpty);
      expect(chart.copyText, '3');
    });

    test('Scenario 不认识的图：以后新加的画法按不认识的积木跳过', () {
      final chart = PluginBlock.fromJson({'type': 'chart', 'kind': 'radar', 'value': '3', 'from': '2026-12-25', 'to': '2026-12-25', 'points': []});
      expect(chart, isA<UnsupportedBlock>());
      for (final kind in [null, 3]) {
        final odd = PluginBlock.fromJson({'type': 'chart', 'kind': kind, 'value': '3', 'from': '2026-12-25', 'to': '2026-12-25', 'points': []});
        expect(odd, isA<UnsupportedBlock>(), reason: 'kind 是 $kind');
      }
    });

    test('图缺了必填的、或者写法变了：只跳过这一张，不连累整段聊天记录', () {
      const ok = {'type': 'chart', 'kind': 'line', 'value': '62.4', 'from': '2026-12-24', 'to': '2026-12-25', 'ticks': [62, 63], 'points': [{'day': '2026-12-24', 'value': 62.4}]};
      expect(PluginBlock.fromJson(ok), isA<ChartBlock>());
      for (final (name, change) in [
        ('没有大字', {'value': null}), ('大字变成了数', {'value': 62.4}), ('没有起始日', {'from': null}), ('日期写法变了', {'to': '2026/12/25'}),
        ('没有每天的数', {'points': null}), ('每天的数变成了文字', {'points': [{'day': '2026-12-24', 'value': '62.4'}]}), ('折线没有刻度', {'ticks': null}), ('只有一个刻度', {'ticks': [62]}),
      ]) {
        final card = PluginChatCard.fromJson({'blocks': [{...ok, ...change}, {'type': 'text', 'text': '看全部'}]});
        expect(card.blocks.first, isA<UnsupportedBlock>(), reason: name);
        expect(card.blocks.last, isA<TextBlock>(), reason: name);
      }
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

  group('RecipeDraft：数字怎么汇总、什么时候用', () {
    RecipeDraft weight({String? agg, String when = ''}) => RecipeDraft.fromJson({
          'name': '体重记录', 'icon': {'glyph': '重', 'color': '#2563EB'}, 'intro': '…',
          'record': {'fields': [
            {'key': 'f1', 'label': '体重', 'type': 'number', 'unit': '公斤', if (agg != null) 'agg': agg},
          ]},
          'abilities': [{'action': 'add_record', if (when.isNotEmpty) 'when': when, 'example': '今天早上 62.5 公斤'}],
        });
    Map<String, dynamic> fieldOf(RecipeDraft d) => ((d.toJson()['record'] as Map)['fields'] as List).first as Map<String, dynamic>;
    Map<String, dynamic> abilityOf(RecipeDraft d) => (d.toJson()['abilities'] as List).first as Map<String, dynamic>;

    test('只看最近一次：读得出、发得回；没标明的旧插件包是加起来', () {
      expect(weight(agg: 'latest').fields.first.latestOnly, isTrue);
      expect(fieldOf(weight(agg: 'latest'))['agg'], 'latest');
      expect(weight().fields.first.latestOnly, isFalse);
      expect(weight(agg: 'sum').fields.first.latestOnly, isFalse);
      expect(fieldOf(weight()).containsKey('agg'), isFalse, reason: '不写就是加起来');
    });

    test('改成别的类型后不带这个标记', () {
      final draft = weight(agg: 'latest')..fields.first.type = RecipeFieldType.text;
      expect(fieldOf(draft), {'key': 'f1', 'label': '体重', 'type': 'text'});
    });

    test('没有"什么时候用"时不发，后端按例句生成；用户自己写过的照发', () {
      expect(abilityOf(weight()), {'action': 'add_record', 'example': '今天早上 62.5 公斤'});
      expect(abilityOf(weight(when: '用户说体重时'))['when'], '用户说体重时');
    });

    test('copy：改了副本，原来的不变', () {
      final original = weight();
      final copy = original.copy()
        ..name = '改过'
        ..fields.first.label = '改过'
        ..abilities.first.example = '改过';
      expect([original.name, original.fields.first.label, original.abilities.first.example], ['体重记录', '体重', '今天早上 62.5 公斤']);
      expect(copy.fields.first.key, 'f1');
    });

    test('copy：选项和自己写的内容也是新的一份', () {
      final original = RecipeDraft.fromJson({
        'name': '记账本', 'icon': {'glyph': '账', 'color': '#2563EB'}, 'intro': '…', 'abilities': [],
        'record': {'fields': [{'key': 'f1', 'label': '花在哪', 'type': 'choice', 'options': ['吃饭', '交通']}]},
        'daily': {'source': 'pool', 'pool': ['先完成，再完美'], 'order': 'sequential'},
      });
      original.copy()
        ..fields.first.options.add('购物')
        ..pool.add('今天也要记得喝水');
      expect(original.fields.first.options, ['吃饭', '交通']);
      expect(original.pool, ['先完成，再完美']);
    });
  });

  // ─── BuilderInfo ─────────────────────────────────────────────────────────────

  group('RecipeDraft：到点提醒', () {
    final remind = {'times': ['17:30'], 'days': [1, 2, 3, 4, 5], 'text': '今天怎么样？'};

    test('有就是开着；关了不发给后端，改过的时间和话还留在草稿里', () {
      final draft = RecipeDraft.fromJson({'name': '下班三问', 'remind': remind});
      expect(draft.remindOn, isTrue);
      expect(draft.toJson()['remind'], remind);
      draft.remindOn = false;
      expect(draft.toJson(), isNot(contains('remind')));
      expect([draft.remindTimes, draft.remindDays, draft.remindText], [['17:30'], [1, 2, 3, 4, 5], '今天怎么样？']);
    });

    test('没有的是关着；copy 出来的改了时间，原来的不变', () {
      expect(RecipeDraft.fromJson({'name': '喝水'}).remindOn, isFalse);
      final original = RecipeDraft.fromJson({'name': '下班三问', 'remind': remind});
      original.copy().remindTimes.add('18:00');
      expect(original.remindTimes, ['17:30']);
    });
  });

  group('RecipeDraft：练习计划', () {
    Map<String, dynamic> package() => {
          'name': '俯卧撑', 'icon': {'glyph': '俯', 'color': '#DB2777'}, 'intro': '一共 12 周，每周 3 次', 'abilities': <Object>[],
          'plan': planJson(),
        };

    test('有计划的读进来再存，内容不变；没写怎么练的不带这个键', () {
      final draft = RecipeDraft.fromJson(package());
      final plan = draft.plan!;
      expect([plan.start, plan.stages.map((s) => s.name)], ['开始练俯卧撑', ['打基础', '上强度', '冲目标']]);
      final PlanStageDraft(:weeks, :outcome, :practices) = plan.stages.first;
      expect([weeks, outcome], [4, '一次能做 15 个跪姿的']);
      final PracticeDraft(:title, :timesPerWeek, :minutes, :howTo) = practices.single;
      expect([title, timesPerWeek, minutes, howTo], ['跪姿俯卧撑', 3, 20, '膝盖着地，胸口贴近地面再撑起来']);
      expect(plan.stages.last.practices.single.howTo, '');
      expect(draft.toJson(), package());
    });

    test('没有计划的旧插件读进来再存，一字不变，也不多出计划', () {
      final old = {
        'name': '读书会', 'icon': {'glyph': '书', 'color': '#2563EB'}, 'intro': '记读了什么，写书评',
        'record': {'fields': [
          {'key': 'f1', 'label': '页数', 'type': 'number', 'unit': '页', 'agg': 'latest'},
          {'key': 'f2', 'label': '哪本', 'type': 'choice', 'options': ['小说', '历史']},
        ]},
        'abilities': [
          {'action': 'add_record', 'when': '用户说读了多少页时'},
          {'action': 'ask_model', 'when': '用户要写书评时', 'example': '写个书评', 'prompt': '写两百字', 'recentDays': 14},
        ],
        'daily': {'source': 'pool', 'pool': ['开卷有益', '每天十页'], 'order': 'random'},
        'page': {'show': 'text', 'text': '每周日整理一次'},
        'remind': {'times': ['21:00'], 'days': [7], 'text': '今天读了吗？'},
      };
      final draft = RecipeDraft.fromJson(old);
      expect(draft.plan, isNull);
      expect(draft.toJson(), old);
    });

    test('去掉计划就不发给后端', () {
      final draft = RecipeDraft.fromJson(package())..plan = null;
      expect(draft.toJson(), isNot(contains('plan')));
    });

    test('新的一份：一段 4 周，里面一项空的，每周 3 次、每次 20 分钟', () {
      expect(PlanDraft().toJson(), {
        'start': '',
        'stages': [{'name': '', 'weeks': 4, 'outcome': '', 'practices': [{'title': '', 'timesPerWeek': 3, 'minutes': 20}]}],
      });
    });

    test('copy：改了副本里的一段、一项、说法，原来的不变', () {
      final original = RecipeDraft.fromJson(package());
      for (final plan in [original.copy().plan!, original.plan!.copy()]) {
        plan
          ..start = '改过'
          ..stages.first.practices.first.title = '改过'
          ..stages.first.practices.add(PracticeDraft())
          ..stages.removeLast();
      }
      expect(original.toJson(), package());
    });

    test('读不出来的旧插件缺了几样：照缺省的读进来，才改得好', () {
      final plan = PlanDraft.fromJson({'stages': [{'name': '打基础', 'practices': [{'title': '跪姿俯卧撑'}]}, {'name': '上强度'}]});
      expect(plan.toJson(), {
        'start': '',
        'stages': [
          {'name': '打基础', 'weeks': 4, 'outcome': '', 'practices': [{'title': '跪姿俯卧撑', 'timesPerWeek': 3, 'minutes': 20}]},
          {'name': '上强度', 'weeks': 4, 'outcome': '', 'practices': [{'title': '', 'timesPerWeek': 3, 'minutes': 20}]},
        ],
      });
      for (final odd in [<String, dynamic>{}, {'stages': <Object>[]}, {'stages': [{'practices': <Object>[]}]}]) {
        expect(PlanDraft.fromJson(odd).toJson(), PlanDraft().toJson(), reason: '$odd：至少有一段，一段里至少有一项');
      }
    });
  });

  group('BuilderInfo', () {
    Map<String, dynamic> purpose(String id) => {
          'id': id, 'title': '记东西，回头看', 'description': '你说一句，它记下来', 'glyph': '记', 'color': '#2563EB',
          'examples': [
            {
              'id': 'water', 'label': '喝水', 'sample': '',
              'draft': {
                'name': '喝水记录', 'icon': {'glyph': '水', 'color': '#2563EB'}, 'intro': '…', 'abilities': [],
              },
            },
          ],
        };

    test('fromJson 解析 canCreate、用途和例子、颜色、限制', () {
      final info = BuilderInfo.fromJson({
        'canCreate': true,
        'purposes': [purpose('log')],
        'colors': ['#7C3AED', '#2563EB'],
        'limits': {'name': 12, 'fields': 6},
      });
      expect(info.canCreate, isTrue);
      final log = info.purposes.single;
      expect([log.kind, log.title, log.description, log.glyph, log.color], [PurposeKind.log, '记东西，回头看', '你说一句，它记下来', '记', '#2563EB']);
      expect([log.examples.single.id, log.examples.single.label, log.examples.single.sample], ['water', '喝水', '']);
      expect(log.examples.single.draft.name, '喝水记录');
      expect(info.colors, ['#7C3AED', '#2563EB']);
      expect(info.limits['name'], 12);
    });

    test('Scenario App 不认识的用途：跳过，不报错', () {
      final info = BuilderInfo.fromJson({
        'canCreate': true,
        'purposes': [{'id': 'someday', 'schedule': '以后才有的东西'}, purpose('write'), purpose('inbox')],
        'colors': <String>[], 'limits': <String, int>{},
      });
      expect(info.purposes.map((p) => p.kind), [PurposeKind.write, PurposeKind.inbox]);
    });

    test('例子的问话：先放进草稿，提醒还是关着；例子自己不变', () {
      final example = ExampleInfo.fromJson({'id': 'w', 'label': '体重', 'ask': '今天体重多少？', 'draft': {'name': '体重记录'}});
      final draft = example.start();
      expect([draft.remindOn, draft.remindText], [false, '今天体重多少？']);
      expect(example.draft.remindText, '');
    });

    test('旧后端没有 purposes：按不能新建处理', () {
      final info = BuilderInfo.fromJson({
        'canCreate': true, 'templates': [], 'colors': <String>[], 'limits': <String, int>{},
      });
      expect(info.canCreate, isFalse);
      expect(info.purposes, isEmpty);
    });

    test('limits 值为 double 时解析为 int', () {
      final info = BuilderInfo.fromJson({
        'canCreate': true, 'purposes': [], 'colors': <String>[], 'limits': {'name': 12.0},
      });
      expect(info.limits['name'], 12);
    });
  });

  // ─── 建好以后的样子 ───────────────────────────────────────────────────────────

  group('RecipeScene', () {
    final card = {'title': '喝水记录', 'blocks': [{'type': 'text', 'text': '已记下：杯数 2杯'}]};

    test('四种场合都解析得出来', () {
      final scenes = RecipeScene.listFromJson([
        {'type': 'chat', 'say': '刚喝了两杯水', 'reply': '记好了', 'card': card, 'ai': false, 'alsoAsk': '这周喝了多少水'},
        {'type': 'daily', 'card': card, 'ai': true},
        {'type': 'page', 'blocks': [{'type': 'empty', 'title': '还没有记录'}]},
        {'type': 'organize', 'say': '把收集箱整理一下', 'list': '整理出 2 条', 'agree': '都建', 'done': '建好了', 'card': card},
      ]);
      final chat = scenes[0] as ChatScene;
      expect([chat.say, chat.reply, chat.ai, chat.alsoAsk], ['刚喝了两杯水', '记好了', false, '这周喝了多少水']);
      expect((chat.card.blocks.single as TextBlock).text, '已记下：杯数 2杯');
      expect((scenes[1] as DailyScene).ai, isTrue);
      expect((scenes[2] as PageScene).blocks.single, isA<EmptyBlock>());
      final organize = scenes[3] as OrganizeScene;
      expect([organize.say, organize.list, organize.agree, organize.done], ['把收集箱整理一下', '整理出 2 条', '都建', '建好了']);
      expect(organize.card, isNotNull);
    });

    test('没有例句、没有"也可以问"、没有卡片时是空的', () {
      final scenes = RecipeScene.listFromJson([
        {'type': 'chat', 'reply': '写好了', 'card': card, 'ai': true},
        {'type': 'organize', 'list': '…', 'agree': '…', 'done': '…'},
      ]);
      expect((scenes[0] as ChatScene).say, isNull);
      expect((scenes[0] as ChatScene).alsoAsk, isNull);
      expect((scenes[1] as OrganizeScene).card, isNull);
    });

    test('想开始的时候：说一句、给看怎么排、同意、排好了和第一次练习', () {
      final [scene] = RecipeScene.listFromJson([
        {
          'type': 'plan', 'say': '开始练俯卧撑', 'reply': '从"打基础"开始。这样排可以吗？', 'card': card,
          'agree': '行', 'done': '排好了，第一次是今晚 19:30。', 'task': {'title': '跪姿俯卧撑', 'time': '19:30-19:50'},
        },
      ]);
      final plan = scene as PlanScene;
      expect([plan.say, plan.reply, plan.agree, plan.done, plan.taskTitle, plan.taskTime],
          ['开始练俯卧撑', '从"打基础"开始。这样排可以吗？', '行', '排好了，第一次是今晚 19:30。', '跪姿俯卧撑', '19:30-19:50']);
      expect(plan.card.blocks, hasLength(1));
    });

    test('不认识的场合跳过，不报错', () {
      expect(RecipeScene.listFromJson([{'type': 'chart', 'points': 3}, {'type': 'daily', 'card': card, 'ai': false}]), [isA<DailyScene>()]);
    });
  });

  test('RecipeScene：到点提醒，能答的带着答案、回答和卡片，只叫一声的没有', () {
    final [asks, nudges] = RecipeScene.listFromJson([
      {
        'type': 'remind', 'schedule': '每天 21:00', 'text': '今天体重多少？', 'answer': '62.5', 'reply': '记好了',
        'card': {'blocks': [{'type': 'text', 'text': '已记下：体重 62.5公斤'}]},
      },
      {'type': 'remind', 'schedule': '工作日 10:00', 'text': '起来走走'},
    ]).cast<RemindScene>();
    expect([asks.schedule, asks.text, asks.answer, asks.reply, asks.card?.blocks.length], ['每天 21:00', '今天体重多少？', '62.5', '记好了', 1]);
    expect([nudges.schedule, nudges.text, nudges.answer, nudges.reply, nudges.card], ['工作日 10:00', '起来走走', null, null, null]);
  });

  group('TextBlock：能复制的文字', () {
    test('带标记的能复制，没带的不能', () {
      expect((PluginBlock.fromJson({'type': 'text', 'text': '周报', 'copyable': true}) as TextBlock).copyable, isTrue);
      expect((PluginBlock.fromJson({'type': 'text', 'text': '已记下'}) as TextBlock).copyable, isFalse);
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
