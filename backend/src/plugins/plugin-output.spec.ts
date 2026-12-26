import { describe, it, expect } from 'vitest';
import {
  validatePage,
  validateActionResult,
  validateChatCard,
  PluginOutputError,
  PLUGIN_LIMITS,
  type PluginBlock,
} from './plugin-output';

// 合格的通用 action（非 app: 开头）
const action = { id: 'do_something' };

describe('validatePage – 各种积木合格样例', () => {
  it('section 积木通过，多余字段被去掉', () => {
    const result = validatePage({
      title: '首页',
      blocks: [{ type: 'section', title: '分组', extra: '多余' }],
      extra: '多余',
    });
    expect(result.blocks[0]).toEqual({ type: 'section', title: '分组' });
    expect(result).not.toHaveProperty('extra');
  });

  it('text 积木通过', () => {
    const result = validatePage({ title: '首页', blocks: [{ type: 'text', text: '正文内容' }] });
    expect(result.blocks[0]).toEqual({ type: 'text', text: '正文内容' });
  });

  it('card_list 积木通过，包含 https 链接和动作', () => {
    const result = validatePage({
      title: '首页',
      blocks: [
        {
          type: 'card_list',
          items: [
            {
              title: '标题',
              body: '正文',
              meta: '来源',
              tags: ['标签'],
              link: { url: 'https://example.com', label: '原文' },
              action,
            },
          ],
        },
      ],
    });
    const block = result.blocks[0] as Extract<PluginBlock, { type: 'card_list' }>;
    expect(block.type).toBe('card_list');
    expect(block.items[0].link?.url).toBe('https://example.com');
  });

  it('buttons 积木通过（1 个主按钮）', () => {
    const result = validatePage({
      title: '首页',
      blocks: [{ type: 'buttons', buttons: [{ label: '确认', style: 'primary', action }] }],
    });
    const block = result.blocks[0] as Extract<PluginBlock, { type: 'buttons' }>;
    expect(block.buttons[0].style).toBe('primary');
  });

  it('buttons 积木通过（3 个按钮混合样式）', () => {
    const result = validatePage({
      title: '首页',
      blocks: [
        {
          type: 'buttons',
          buttons: [
            { label: 'A', style: 'primary', action },
            { label: 'B', style: 'secondary', action },
            { label: 'C', style: 'secondary', action },
          ],
        },
      ],
    });
    const block = result.blocks[0] as Extract<PluginBlock, { type: 'buttons' }>;
    expect(block.buttons).toHaveLength(3);
  });

  it('search 积木通过（含可选 value）', () => {
    const result = validatePage({
      title: '首页',
      blocks: [{ type: 'search', placeholder: '搜索...', value: '关键词', action }],
    });
    const block = result.blocks[0] as Extract<PluginBlock, { type: 'search' }>;
    expect(block.value).toBe('关键词');
  });

  it('input 积木通过', () => {
    const result = validatePage({
      title: '首页',
      blocks: [
        { type: 'input', placeholder: '请输入', multiline: true, submitLabel: '提交', action },
      ],
    });
    const block = result.blocks[0] as Extract<PluginBlock, { type: 'input' }>;
    expect(block.multiline).toBe(true);
  });

  it('empty 积木通过（含可选 body）', () => {
    const result = validatePage({
      title: '首页',
      blocks: [{ type: 'empty', title: '没有内容', body: '稍后再试' }],
    });
    expect(result.blocks[0]).toEqual({ type: 'empty', title: '没有内容', body: '稍后再试' });
  });

  it('notice info 和 warning 两种语气都通过', () => {
    const result = validatePage({
      title: '首页',
      blocks: [
        { type: 'notice', tone: 'info', text: '提示' },
        { type: 'notice', tone: 'warning', text: '警告' },
      ],
    });
    expect(result.blocks[0]).toEqual({ type: 'notice', tone: 'info', text: '提示' });
    expect(result.blocks[1]).toEqual({ type: 'notice', tone: 'warning', text: '警告' });
  });
});

describe('validatePage – 被拒绝的情况', () => {
  it('不认识的积木被拒：抛出 PluginOutputError', () => {
    expect(() =>
      validatePage({ title: '首页', blocks: [{ type: 'table', rows: [] }] }),
    ).toThrow(PluginOutputError);
  });

  it('http:// 链接被拒', () => {
    expect(() =>
      validatePage({
        title: '首页',
        blocks: [{ type: 'card_list', items: [{ link: { url: 'http://example.com' } }] }],
      }),
    ).toThrow(PluginOutputError);
  });

  it('超长标题（> 80 字）被拒', () => {
    expect(() =>
      validatePage({ title: 'x'.repeat(PLUGIN_LIMITS.title + 1), blocks: [] }),
    ).toThrow(PluginOutputError);
  });

  it('积木超过 60 个被拒', () => {
    const blocks = Array.from({ length: PLUGIN_LIMITS.pageBlocks + 1 }, () => ({
      type: 'text' as const,
      text: 'x',
    }));
    expect(() => validatePage({ title: '首页', blocks })).toThrow(PluginOutputError);
  });

  it('卡片超过 50 张被拒', () => {
    const items = Array.from({ length: PLUGIN_LIMITS.cardsPerList + 1 }, () => ({
      title: 'x',
    }));
    expect(() =>
      validatePage({ title: '首页', blocks: [{ type: 'card_list', items }] }),
    ).toThrow(PluginOutputError);
  });

  it('按钮超过 3 个被拒', () => {
    const buttons = Array.from({ length: PLUGIN_LIMITS.buttonsPerRow + 1 }, () => ({
      label: 'x',
      style: 'primary' as const,
      action,
    }));
    expect(() =>
      validatePage({ title: '首页', blocks: [{ type: 'buttons', buttons }] }),
    ).toThrow(PluginOutputError);
  });

  it('按钮为 0 个被拒', () => {
    expect(() =>
      validatePage({ title: '首页', blocks: [{ type: 'buttons', buttons: [] }] }),
    ).toThrow(PluginOutputError);
  });

  it('卡片标题 80 字通过（边界值）', () => {
    const result = validatePage({
      title: '首页',
      blocks: [{ type: 'card_list', items: [{ title: 'x'.repeat(PLUGIN_LIMITS.title) }] }],
    });
    const block = result.blocks[0] as Extract<PluginBlock, { type: 'card_list' }>;
    expect(block.items[0].title).toHaveLength(PLUGIN_LIMITS.title);
  });

  it('卡片标题 81 字被拒', () => {
    expect(() =>
      validatePage({
        title: '首页',
        blocks: [{ type: 'card_list', items: [{ title: 'x'.repeat(PLUGIN_LIMITS.title + 1) }] }],
      }),
    ).toThrow(PluginOutputError);
  });

  it('卡片正文 2000 字通过（边界值）', () => {
    const result = validatePage({
      title: '首页',
      blocks: [{ type: 'card_list', items: [{ body: 'x'.repeat(PLUGIN_LIMITS.text) }] }],
    });
    const block = result.blocks[0] as Extract<PluginBlock, { type: 'card_list' }>;
    expect(block.items[0].body).toHaveLength(PLUGIN_LIMITS.text);
  });

  it('卡片正文 2001 字被拒', () => {
    expect(() =>
      validatePage({
        title: '首页',
        blocks: [{ type: 'card_list', items: [{ body: 'x'.repeat(PLUGIN_LIMITS.text + 1) }] }],
      }),
    ).toThrow(PluginOutputError);
  });

  it('empty 积木 body 2001 字被拒', () => {
    expect(() =>
      validatePage({
        title: '首页',
        blocks: [{ type: 'empty', title: '空状态', body: 'x'.repeat(PLUGIN_LIMITS.text + 1) }],
      }),
    ).toThrow(PluginOutputError);
  });

  it('超过 64 KB 被拒', () => {
    // 35 个 2000 字文字块 ≈ 70 KB，远超 64 KB 限制
    const bigText = 'x'.repeat(PLUGIN_LIMITS.text);
    const blocks = Array.from({ length: 35 }, () => ({
      type: 'text' as const,
      text: bigText,
    }));
    expect(() => validatePage({ title: '首页', blocks })).toThrow(PluginOutputError);
  });

  it('app:open_detail 通过', () => {
    const result = validatePage({
      title: '首页',
      blocks: [
        {
          type: 'buttons',
          buttons: [{ label: '打开', style: 'primary', action: { id: 'app:open_detail' } }],
        },
      ],
    });
    const block = result.blocks[0] as Extract<PluginBlock, { type: 'buttons' }>;
    expect(block.buttons[0].action.id).toBe('app:open_detail');
  });

  it('其他 app: 开头的动作被拒', () => {
    expect(() =>
      validatePage({
        title: '首页',
        blocks: [
          {
            type: 'buttons',
            buttons: [
              { label: 'x', style: 'primary', action: { id: 'app:forbidden_action' } },
            ],
          },
        ],
      }),
    ).toThrow(PluginOutputError);
  });
});

describe('validateChatCard', () => {
  it('允许 text、card_list、notice 这几种积木', () => {
    const result = validateChatCard({
      title: '今日新闻',
      blocks: [
        { type: 'text', text: '内容' },
        { type: 'card_list', items: [{ title: '条目' }] },
        { type: 'notice', tone: 'info', text: '提示' },
      ],
    });
    expect(result.blocks).toHaveLength(3);
    expect(result.title).toBe('今日新闻');
  });

  it('buttons 积木在聊天卡片里被拒', () => {
    expect(() =>
      validateChatCard({
        blocks: [{ type: 'buttons', buttons: [{ label: 'x', style: 'primary', action }] }],
      }),
    ).toThrow(PluginOutputError);
  });

  it('section 积木在聊天卡片里被拒', () => {
    expect(() =>
      validateChatCard({ blocks: [{ type: 'section', title: '分组' }] }),
    ).toThrow(PluginOutputError);
  });

  it('search 积木在聊天卡片里被拒', () => {
    expect(() =>
      validateChatCard({
        blocks: [{ type: 'search', placeholder: '搜索', action }],
      }),
    ).toThrow(PluginOutputError);
  });

  it('input 积木在聊天卡片里被拒', () => {
    expect(() =>
      validateChatCard({
        blocks: [
          { type: 'input', placeholder: '输入', multiline: false, submitLabel: '提交', action },
        ],
      }),
    ).toThrow(PluginOutputError);
  });

  it('empty 积木在聊天卡片里被拒', () => {
    expect(() =>
      validateChatCard({ blocks: [{ type: 'empty', title: '空' }] }),
    ).toThrow(PluginOutputError);
  });

  it('多余字段被去掉', () => {
    const result = validateChatCard({
      title: '标题',
      blocks: [{ type: 'text', text: '内容', extra: '多余' }],
      extra: '多余',
    });
    expect(result).not.toHaveProperty('extra');
    expect(result.blocks[0]).not.toHaveProperty('extra');
  });

  it('聊天卡片标题 81 字被拒', () => {
    expect(() =>
      validateChatCard({
        title: 'x'.repeat(PLUGIN_LIMITS.title + 1),
        blocks: [{ type: 'text', text: '内容' }],
      }),
    ).toThrow(PluginOutputError);
  });
});

describe('validateActionResult', () => {
  it('空结果通过', () => {
    const result = validateActionResult({});
    expect(result.page).toBeUndefined();
    expect(result.toast).toBeUndefined();
  });

  it('含有 toast 通过', () => {
    expect(validateActionResult({ toast: '操作成功' }).toast).toBe('操作成功');
  });

  it('含有合格 page 通过', () => {
    const result = validateActionResult({
      page: { title: '结果页', blocks: [{ type: 'text', text: '完成' }] },
    });
    expect(result.page?.title).toBe('结果页');
  });

  it('page 里有不认识的积木类型被拒', () => {
    expect(() =>
      validateActionResult({ page: { title: '结果页', blocks: [{ type: 'unknown' }] } }),
    ).toThrow(PluginOutputError);
  });

  it('多余字段被去掉', () => {
    const result = validateActionResult({ toast: 'ok', extra: '多余' });
    expect(result).not.toHaveProperty('extra');
  });
});

describe('卡片的专供复制全文 copy_text', () => {
  const pageWith = (card: Record<string, unknown>) => ({
    title: '首页',
    blocks: [{ type: 'card_list', items: [card] }],
  });

  it('页面里的卡片带 copy_text 通过且字段保留', () => {
    const result = validatePage(pageWith({ title: '标题', body: '前半截', copy_text: '前半截加后半截' }));
    const block = result.blocks[0] as Extract<PluginBlock, { type: 'card_list' }>;
    expect(block.items[0].copy_text).toBe('前半截加后半截');
  });

  it('聊天卡片里的卡片带 copy_text 通过且字段保留', () => {
    const result = validateChatCard({
      blocks: [{ type: 'card_list', items: [{ title: '标题', copy_text: '全文' }] }],
    });
    const block = result.blocks[0] as Extract<PluginBlock, { type: 'card_list' }>;
    expect(block.items[0].copy_text).toBe('全文');
  });

  it('copy_text 恰好 2000 字通过，2001 字被拒', () => {
    expect(() =>
      validatePage(pageWith({ copy_text: 'x'.repeat(PLUGIN_LIMITS.text) })),
    ).not.toThrow();
    expect(() =>
      validatePage(pageWith({ copy_text: 'x'.repeat(PLUGIN_LIMITS.text + 1) })),
    ).toThrow(PluginOutputError);
  });

  it('不带 copy_text 的卡片行为不变，结果里没有这个字段', () => {
    const result = validatePage(pageWith({ title: '标题', body: '正文' }));
    const block = result.blocks[0] as Extract<PluginBlock, { type: 'card_list' }>;
    expect(block.items[0]).toEqual({ title: '标题', body: '正文' });
  });

  it('copy_text 计入整份 64 KB：全文撑过上限时整页被拒', () => {
    const items = Array.from({ length: 12 }, () => ({ copy_text: '字'.repeat(PLUGIN_LIMITS.text) }));
    expect(() =>
      validatePage({ title: '首页', blocks: [{ type: 'card_list', items }] }),
    ).toThrow(PluginOutputError);
  });

  it('不认识的字段仍被丢弃', () => {
    const result = validatePage(pageWith({ title: '标题', copyText: '写错了名字', extra: 1 }));
    const block = result.blocks[0] as Extract<PluginBlock, { type: 'card_list' }>;
    expect(block.items[0]).toEqual({ title: '标题' });
  });
});

describe('能复制的文字', () => {
  const copyable = { type: 'text', text: '本周完成：登录页改版', copyable: true };
  const plain = { type: 'text', text: '已记下：杯数 2杯' };

  it('卡片和页面里标明能复制的文字通过检查，标记保留；没标的不多出标记', () => {
    expect(validateChatCard({ blocks: [copyable, plain] }).blocks).toEqual([copyable, plain]);
    expect(validatePage({ title: '周报', blocks: [copyable, plain] }).blocks).toEqual([copyable, plain]);
  });

  it('标记不是真假值：不合格', () => {
    expect(() => validateChatCard({ blocks: [{ ...copyable, copyable: 'yes' }] })).toThrow(PluginOutputError);
  });
});

describe('图', () => {
  const line = {
    type: 'chart', kind: 'line', title: '体重', value: '62.4', suffix: '公斤', unit: '公斤', note: '12-24，比 11-26 少了 1.6 公斤',
    from: '2026-11-26', to: '2026-12-25', ticks: [62, 63, 64],
    points: [{ day: '2026-11-26', value: 64 }, { day: '2026-12-24', value: 62.4 }],
  };
  const bar = {
    type: 'chart', kind: 'bar', value: '4', suffix: '杯一天', unit: '杯', note: '最近 14 天一共 8 杯，记了 2 天',
    from: '2026-12-12', to: '2026-12-25', ticks: [0, 2, 4, 6], points: [{ day: '2026-12-23', value: 5 }, { day: '2026-12-25', value: 3 }],
  };
  const month = {
    type: 'chart', kind: 'month', value: '3', suffix: '天连续', from: '2026-11-23', to: '2026-12-25',
    points: [{ day: '2026-12-22', value: 1 }, { day: '2026-12-23', value: 0 }],
  };
  const pageOf = (chart: object) => validatePage({ title: '页', blocks: [chart] }).blocks[0];
  const cardOf = (chart: object) => validateChatCard({ blocks: [chart] }).blocks[0];

  it.each([['折线', line], ['柱子', bar], ['格子', month]])('%s：插件页和聊天卡片都原样通过，多余的字段去掉', (_, chart) => {
    const extra = { ...chart, color: 'red', points: chart.points.map(p => ({ ...p, note: '多余' })) };
    expect(pageOf(extra)).toEqual(chart);
    expect(cardOf(extra)).toEqual(chart);
  });

  it('只有一个点、一个数都没有、起止是同一天也合格', () => {
    expect(() => pageOf({ ...line, points: [line.points[1]] })).not.toThrow();
    expect(() => pageOf({ ...line, points: [] })).not.toThrow();
    expect(() => pageOf({ ...month, from: '2026-12-25', to: '2026-12-25', points: [] })).not.toThrow();
    expect(() => pageOf({ ...month, from: '2028-02-29', to: '2028-02-29', points: [] })).not.toThrow();
  });

  it('Scenario 图里的日期不对：有一天在起止日期外面，整份不合格', () => {
    const bad = { ...bar, points: [...bar.points, { day: '2026-12-30', value: 2 }] };
    expect(() => pageOf(bad)).toThrow(PluginOutputError);
    expect(() => pageOf(bad)).toThrow('图里的日期不在起止日期之间');
  });

  // 每一例只违反一条规则，后面是报出来的原因：那条检查没了就会漏过去，不会被别的规则顶上
  it.each([
    ['日期没有从早到晚', { ...line, points: [...line.points].reverse() }, '从早到晚'],
    ['同一天有两个数', { ...line, points: [line.points[0], line.points[0]] }, '从早到晚'],
    ['有一天比第一天还早', { ...bar, points: [{ day: '2026-12-11', value: 2 }, ...bar.points] }, '起止日期之间'],
    ['日期不存在', { ...line, points: [{ day: '2026-11-31', value: 62 }] }, 'YYYY-MM-DD'],
    ['这一年没有 2 月 29 日', { ...line, from: '2026-02-29', to: '2026-03-01', points: [] }, 'YYYY-MM-DD'],
    ['日期写法不对', { ...line, from: '2026-12-6', points: [] }, 'YYYY-MM-DD'],
    ['日期后面带着时间', { ...line, to: '2026-12-25T00:00:00Z', points: [] }, 'YYYY-MM-DD'],
    ['开始比结束还晚', { ...line, from: '2026-12-26', points: [] }, '1 到 62 天'],
    ['超过 62 天', { ...line, from: '2026-10-24', points: [] }, '1 到 62 天'],
    ['折线没有刻度', { ...line, ticks: undefined }, '要有刻度'],
    ['柱子没有刻度', { ...bar, ticks: undefined }, '要有刻度'],
    ['刻度只有一个', { ...line, ticks: [64], points: [line.points[0]] }, '>=2 items'],
    ['刻度超过 6 个', { ...line, ticks: [59, 60, 61, 62, 63, 64, 65] }, '<=6 items'],
    ['刻度不是从小到大', { ...line, ticks: [62, 64, 63, 65] }, '从小到大'],
    ['刻度有重复的', { ...line, ticks: [62, 63, 63, 64] }, '从小到大'],
    ['有个数比最小的刻度还小', { ...line, ticks: [63, 64] }, '包住'],
    ['有个数比最大的刻度还大', { ...line, ticks: [62, 63] }, '包住'],
    ['格子带了刻度', { ...month, ticks: [0, 1] }, '格子没有刻度'],
    ['格子里的数不是 0 或 1', { ...month, points: [{ day: '2026-12-22', value: 0.5 }] }, '0 或 1'],
    ['数不是有限的数', { ...line, points: [{ day: '2026-12-24', value: NaN }] }, 'expected number'],
    ['名字太长', { ...line, title: '长'.repeat(81) }, '<=80 characters'],
    ['大字太长', { ...line, value: '1'.repeat(25) }, '<=24 characters'],
    ['小字太长', { ...line, suffix: '长'.repeat(25) }, '<=24 characters'],
    ['单位太长', { ...line, unit: '长'.repeat(25) }, '<=24 characters'],
    ['说明太长', { ...line, note: '长'.repeat(121) }, '<=120 characters'],
    ['不认识的画法', { ...line, kind: 'pie' }, 'expected one of'],
  ])('%s：不合格', (_, chart, reason) => {
    for (const check of [pageOf, cardOf]) {
      expect(() => check(chart)).toThrow(PluginOutputError);
      expect(() => check(chart)).toThrow(reason);
    }
  });

  it('正好 62 天、6 个刻度合格', () => {
    expect(() => pageOf({ ...line, from: '2026-10-25', ticks: [60, 61, 62, 63, 64, 65] })).not.toThrow();
  });

  it('插件页一共九种积木，聊天卡片只有文字、卡片列表、提示条和图四种', () => {
    const samples: Record<string, object> = {
      section: { type: 'section', title: '标题' }, text: { type: 'text', text: '文字' }, card_list: { type: 'card_list', items: [] },
      buttons: { type: 'buttons', buttons: [{ label: '好', style: 'primary', action: { id: 'ok' } }] },
      search: { type: 'search', placeholder: '搜', action: { id: 's' } },
      input: { type: 'input', placeholder: '写', multiline: false, submitLabel: '好', action: { id: 'i' } },
      empty: { type: 'empty', title: '空' }, notice: { type: 'notice', tone: 'info', text: '提示' }, chart: line,
    };
    const passes = (check: (block: object) => unknown) => Object.keys(samples).filter(k => { try { check(samples[k]); return true; } catch { return false; } });
    expect(passes(pageOf)).toEqual(Object.keys(samples));
    expect(Object.keys(samples)).toHaveLength(9);
    expect(passes(cardOf)).toEqual(['text', 'card_list', 'notice', 'chart']);
  });
});
