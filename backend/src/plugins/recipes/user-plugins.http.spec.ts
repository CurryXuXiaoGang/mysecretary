import { describe, it, expect, afterAll, afterEach, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { AIMessage } from '@langchain/core/messages';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { createPluginsApp, insertRecipe, PLUGINS_ENTITIES, resetPluginsDb, type PluginsAppOptions } from '../testing/plugins-http-fixture';
import { RECIPE_COLORS } from './recipe-package';
import { recipePurposes } from './recipe-purposes';
import type { Language } from '../../i18n/language';
import { TestAccountOwners } from '../../test-account/test-account-owners';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);
afterAll(async () => { await destroyTestDataSource(ds); });

let ctx: Awaited<ReturnType<typeof createPluginsApp>> | undefined;
let userA: string;
let userB: string;

async function start(options: PluginsAppOptions = {}) {
  ctx = await createPluginsApp(ds!, [], [], options);
  return ctx;
}
const auth = (userId: string) => ({ Authorization: `Bearer ${ctx!.tokenFor(userId)}` });

beforeEach(async () => {
  if (ds) [userA, userB] = await resetPluginsDb(ds);
});
afterEach(async () => {
  await ctx?.app.close();
  ctx = undefined;
});

describe.skipIf(!ds)('GET /api/plugins/builder（Task 6.1）', () => {
  it('白名单里的用户：canCreate 为真，拿到五类用途、8 种颜色和上限', async () => {
    await start({ allowedUserIds: [userA] });
    const res = await request(ctx!.baseUrl).get('/api/plugins/builder').set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body.canCreate).toBe(true);
    expect(res.body.purposes.map((p: { id: string }) => p.id)).toEqual(['log', 'daily', 'write', 'inbox', 'remind']);
    expect(res.body.purposes[0].examples[0]).toMatchObject({ id: 'water', label: '喝水', draft: { name: '喝水记录' } });
    expect(res.body).not.toHaveProperty('templates');
    expect(res.body.colors).toEqual([...RECIPE_COLORS]);
    expect(res.body.limits).toMatchObject({ plugins: 20, unit: 4, optionLabel: 8, example: 30 });
  });

  it('不在白名单：照样 200（不是"插件不存在"），canCreate 为假', async () => {
    await start({ allowedUserIds: [userA] });
    const res = await request(ctx!.baseUrl).get('/api/plugins/builder').set(auth(userB));
    expect(res.status).toBe(200);
    expect(res.body.canCreate).toBe(false);
    expect(res.body).not.toHaveProperty('description');
  });

  it('白名单写 "*"：所有人都能建', async () => {
    await start({ allowedUserIds: ['*'] });
    const a = await request(ctx!.baseUrl).get('/api/plugins/builder').set(auth(userA));
    const b = await request(ctx!.baseUrl).get('/api/plugins/builder').set(auth(userB));
    expect([a.body.canCreate, b.body.canCreate]).toEqual([true, true]);
  });

  it('没配白名单：谁都不能建', async () => {
    await start({});
    const res = await request(ctx!.baseUrl).get('/api/plugins/builder').set(auth(userA));
    expect(res.body.canCreate).toBe(false);
  });

  it('用途和例子的文字跟请求语言走', async () => {
    await start({ allowedUserIds: [userA] });
    const res = await request(ctx!.baseUrl).get('/api/plugins/builder').set(auth(userA)).set('Accept-Language', 'en');
    expect(res.body.purposes[0].title).toBe('Keep a log');
    expect(res.body.purposes[0].examples[0].draft.name).toBe('Water log');
  });
});

const WATER_DRAFT = {
  name: '喝水记录',
  icon: { glyph: '水', color: '#2563EB' },
  intro: '每天记一记喝了几杯水',
  record: { fields: [{ label: '杯数', type: 'number', unit: '杯' }] },
  abilities: [
    { action: 'add_record', when: '用户说喝了水时', example: '刚喝了两杯水' },
    { action: 'show_recent', when: '用户问最近喝了多少水时' },
  ],
  daily: { source: 'model', prompt: '写一句提醒喝水的话' },
  page: { show: 'records' },
};

describe.skipIf(!ds)('POST /api/plugins/mine/preview 和 POST /api/plugins/mine（Task 6.2）', () => {
  const model = { invoke: vi.fn() };
  const credits = { hasBalance: vi.fn().mockResolvedValue(true), consume: vi.fn() };
  beforeEach(() => {
    model.invoke.mockReset();
    credits.hasBalance.mockClear();
    credits.consume.mockClear();
  });
  const startAllowingA = () => start({ allowedUserIds: [userA], model: model as never, credits });

  it('Scenario 不在白名单调用接口被拒：预览和新建都返回 403', async () => {
    await startAllowingA();
    const preview = await request(ctx!.baseUrl).post('/api/plugins/mine/preview').set(auth(userB)).send(WATER_DRAFT);
    const create = await request(ctx!.baseUrl).post('/api/plugins/mine').set(auth(userB)).send(WATER_DRAFT);
    expect([preview.status, create.status]).toEqual([403, 403]);
    expect(create.body.message).toBe('你还不能新建或编辑插件');
  });

  const preview = async (draft: object, language = 'zh') => {
    const res = await request(ctx!.baseUrl).post('/api/plugins/mine/preview').set(auth(userA)).set('Accept-Language', language).send(draft);
    expect(res.status).toBe(200);
    return res.body.scenes as Array<Record<string, any>>;
  };
  const exampleDraft = (purpose: string, id: string, language: Language = 'zh') =>
    recipePurposes(language).find(p => p.id === purpose)!.examples.find(e => e.id === id)!.draft;
  const text = (s: string, extra = {}) => ({ type: 'text', text: s, ...extra });

  describe('预览按场合（今天是 2026-12-24 星期四）', () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T02:00:00Z') }); });
    afterEach(() => { vi.useRealTimers(); });

    it('记东西；Scenario 示例和说的话对得上：说两杯，卡片上就是 2 杯；Scenario 最后一步也有图：昨天那根和每日卡片一样', async () => {
      await startAllowingA();
      expect(await preview(exampleDraft('log', 'water'))).toEqual([
        {
          type: 'chat', say: '刚喝了两杯水', reply: '记好了', ai: false, alsoAsk: '这周喝了多少水',
          card: { title: '喝水记录', blocks: [text('已记下：杯数 2杯')] },
        },
        { type: 'daily', ai: false, card: { title: '喝水记录', blocks: [text('昨天 6 杯，这周一共 18 杯')] } },
        { type: 'page', blocks: [
          {
            type: 'chart', kind: 'bar', value: '5.3', suffix: '杯一天', unit: '杯', note: '最近 14 天一共 64 杯，记了 12 天',
            from: '2026-12-11', to: '2026-12-24', ticks: [0, 5, 10],
            points: [4, 6, 6, 0, 8, 4, 6, 6, 0, 4, 8, 4, 6, 2].flatMap((value, i) => (value ? [{ day: `2026-12-${11 + i}`, value }] : [])),
          },
          { type: 'card_list', items: [
            { title: '杯数 2杯', meta: '2026-12-24' }, { title: '杯数 6杯', meta: '2026-12-23' }, { title: '杯数 4杯', meta: '2026-12-22' },
          ] },
        ] },
      ]);
    });

    it('记东西：体重这类只看最近一次的数，前几天的示例只差一点点，不会冒出 187.5 公斤', async () => {
      await startAllowingA();
      const [chat, page] = await preview(exampleDraft('log', 'weight'));
      expect(chat.card.blocks).toEqual([text('已记下：体重 62.5公斤')]);
      expect(page.blocks[1].items.map((i: any) => i.title)).toEqual(['体重 62.5公斤', '体重 62.5公斤', '体重 62.6公斤']);
      expect(page.blocks[0]).toMatchObject({ kind: 'line', value: '62.5', note: '12-24，比 12-11 少了 0.3 公斤', ticks: [62.5, 62.6, 62.7, 62.8] });
    });

    it('记东西：打卡是格子，断过两次；记账只有金额一张图，列表里照样写花在哪', async () => {
      await startAllowingA();
      const pageOf = async (id: string) => (await preview(exampleDraft('log', id))).find(s => s.type === 'page')!.blocks;
      expect((await pageOf('checkin'))[0]).toMatchObject({ kind: 'month', value: '5', suffix: '天连续', note: '最近 5 周做了 12 天' });
      const [chart, list, ...rest] = await pageOf('spending');
      expect(rest).toEqual([]);
      expect(chart).toMatchObject({ kind: 'bar', unit: '元' });
      expect(chart).not.toHaveProperty('title');
      expect(list.items.map((i: any) => i.title)).toEqual(['金额 35元，花在哪 吃饭', '金额 105元，花在哪 吃饭', '金额 70元，花在哪 吃饭']);
    });

    it('只记文字的和以前一样：今天和前两天各一条，没有图', async () => {
      await startAllowingA();
      const draft = { ...exampleDraft('log', 'custom'), name: '读书', intro: '读了什么', record: { fields: [{ label: '书名', type: 'text' }] } };
      const page = (await preview({ ...draft, abilities: [{ action: 'add_record', example: '记一下：活着' }] })).find(s => s.type === 'page')!;
      expect(page.blocks).toEqual([{ type: 'card_list', items: ['2026-12-24', '2026-12-23', '2026-12-22'].map(meta => ({ title: '活着', meta })) }]);
    });

    it('Scenario 最后一步有提醒的样子：排在每日卡片后面、插件页前面；只记一个数的，回的就是那个数', async () => {
      await startAllowingA();
      const remind = { times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '今天体重多少？' };
      const scenes = await preview({ ...exampleDraft('log', 'weight'), daily: { source: 'records_summary' }, remind });
      expect(scenes.map(s => s.type)).toEqual(['chat', 'daily', 'remind', 'page']);
      expect(scenes[2]).toEqual({
        type: 'remind', schedule: '每天 21:00', text: '今天体重多少？', answer: '62.5', reply: '记好了',
        card: { title: '体重记录', blocks: [text('已记下：体重 62.5公斤')] },
      });
      // 画提醒不多记一条：别的几块和没有提醒时一样
      const without = await preview({ ...exampleDraft('log', 'weight'), daily: { source: 'records_summary' } });
      expect(scenes.filter(s => s.type !== 'remind')).toEqual(without);
    });

    it('下班三问：问三句，回的是例句，三项各有各的内容', async () => {
      await startAllowingA();
      const scene = (await preview(exampleDraft('log', 'after-work'))).find(s => s.type === 'remind')!;
      expect(scene).toMatchObject({
        schedule: '工作日 17:30', text: '今天最满意的一件事？\n卡在哪了？\n明天先做什么？', answer: '登录页上线了；测试环境老是挂；明天先写周报', reply: '记好了',
      });
      expect(scene.card.blocks).toEqual([text('已记下：满意的事 登录页上线了，卡住的地方 测试环境老是挂，明天先做 明天先写周报')]);
    });

    it('先存着加上提醒：回的是例句，秘书说存好了、先不排进日程', async () => {
      await startAllowingA();
      const remind = { times: ['20:00'], days: [7], text: '还有什么要先存着的？' };
      const scene = (await preview({ ...exampleDraft('inbox', 'inbox'), remind })).find(s => s.type === 'remind')!;
      expect(scene).toMatchObject({ schedule: '周日 20:00', answer: '先记下来：周五前交报销单', reply: '存好了，先不排进日程' });
    });

    it('只提醒的、不记东西的、没写过例句的：只画通知，不编一问一答', async () => {
      await startAllowingA();
      expect(await preview(exampleDraft('remind', 'walk'))).toEqual([{ type: 'remind', schedule: '工作日 10:00、15:00', text: '坐了好久，起来走走' }]);
      const remind = { times: ['17:00'], days: [5], text: '这周干了什么？' };
      expect((await preview({ ...exampleDraft('write', 'report'), remind })).at(-1)).toEqual({ type: 'remind', schedule: '周五 17:00', text: '这周干了什么？' });
      const old = { ...exampleDraft('log', 'checkin'), abilities: [{ action: 'add_record', when: '用户说打卡时' }], remind };
      expect((await preview(old)).find(s => s.type === 'remind')).toEqual({ type: 'remind', schedule: '周五 17:00', text: '这周干了什么？' });
    });

    it('只记一个数、没写过例句的插件带提醒：只画通知，不编一问一答', async () => {
      await startAllowingA();
      const draft = exampleDraft('log', 'weight');
      const remind = { times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '今天体重多少？' };
      const noExample = { ...draft, abilities: draft.abilities.map((a: { action: string; when: string }) => (a.action === 'add_record' ? { action: a.action, when: '用户说今天体重时' } : a)), remind };
      const scene = (await preview(noExample)).find(s => s.type === 'remind');
      expect(scene).toEqual({ type: 'remind', schedule: '每天 21:00', text: '今天体重多少？' });
    });

    it('每天给我一条：先是第一条，再是全部内容', async () => {
      await startAllowingA();
      const draft = { ...exampleDraft('daily', 'line'), daily: { source: 'pool', pool: ['先完成，再完美', '今天也要记得喝水'], order: 'sequential' } };
      expect(await preview(draft)).toEqual([
        { type: 'daily', ai: false, card: { title: '每日一句', blocks: [text('先完成，再完美')] } },
        { type: 'page', blocks: [{ type: 'card_list', items: [{ body: '先完成，再完美' }, { body: '今天也要记得喝水' }] }] },
      ]);
    });

    it('帮我写东西：AI 写的地方是占位文字，标明 ai', async () => {
      await startAllowingA();
      expect(await preview(exampleDraft('write', 'report'))).toEqual([{
        type: 'chat', say: '帮我把这周写成周报', reply: '写好了', ai: true,
        card: { title: '周报助手', blocks: [text('（AI 会按你的要求写在这里）', { copyable: true })] },
      }]);
    });

    it('先存着：存一件事、看还有什么、安排到从这里拿走为止', async () => {
      await startAllowingA();
      expect(await preview(exampleDraft('inbox', 'inbox'))).toEqual([
        {
          type: 'chat', say: '先记下来：周五前交报销单', reply: '存好了，先不排进日程', ai: false,
          card: { title: '收集箱', blocks: [text('已记下：周五前交报销单')] },
        },
        { type: 'page', blocks: [{ type: 'card_list', items: [
          { title: '周五前交报销单', meta: '2026-12-24' }, { title: '给妈妈买生日礼物', meta: '2026-12-23' },
        ] }] },
        {
          type: 'organize', say: '把收集箱整理一下',
          list: '整理出 2 条：\n1. 交报销单，周五\n2. 买生日礼物，周六，1 小时\n要建哪几条？什么时候做？',
          agree: '都建，礼物改到周日', done: '建好了，这两条已经从收集箱拿走',
          card: { title: '收集箱', blocks: [text('已拿走：\n周五前交报销单\n给妈妈买生日礼物')] },
        },
      ]);
    });

    it('整理成任务没带上存着的内容、或者根本不记东西：画成用户自己说出要整理的事，不画从插件里拿走', async () => {
      await startAllowingA();
      const draft = exampleDraft('inbox', 'inbox');
      const plan = { ...draft.abilities[1], recentDays: undefined };
      for (const changed of [
        { ...draft, abilities: [draft.abilities[0], plan] },
        { ...draft, record: undefined, page: undefined, abilities: [plan] },
      ]) {
        const organize = (await preview(changed)).find(s => s.type === 'organize')!;
        expect(organize.say).toBe('把收集箱整理一下：周五前交报销单，给妈妈买生日礼物');
        expect(organize.done).toBe('建好了');
        expect(organize).not.toHaveProperty('card');
      }
    });

    it('喝水这类再加上整理成任务：建好了不画"拿走"，历史记录要留着', async () => {
      await startAllowingA();
      const water = exampleDraft('log', 'water');
      const plan = { action: 'suggest_tasks', example: '帮我安排一下', prompt: '整理成任务', recentDays: 31 };
      const organize = (await preview({ ...water, abilities: [...water.abilities, plan] })).find(s => s.type === 'organize')!;
      expect(organize.say).toBe('帮我安排一下');
      expect(organize.done).toBe('建好了');
      expect(organize).not.toHaveProperty('card');
    });

    it('先存着：改了要存的那件事，整理时列的也是它，日子挪到后面', async () => {
      await startAllowingA();
      const draft = exampleDraft('inbox', 'inbox');
      for (const [say, task] of [
        ['帮我存一下：给车做保养', '给车做保养'], ['先记着：下周三之前交报告', '交报告，下周三'], ['先记着：周五，交材料', '交材料，周五'],
        ['先记着：明天前台取快递', '前台取快递，明天'], ['Save: pay rent by Friday', 'pay rent, Friday'], ['Save: a cake before birthday', 'a cake before birthday'],
      ]) {
        const scenes = await preview({ ...draft, name: '杂事', abilities: [{ ...draft.abilities[0], example: say }, draft.abilities[1]] });
        expect(scenes[2].list).toContain(`1. ${task}\n`);
        expect(scenes[2].done).toBe('建好了，这两条已经从杂事拿走');
      }
    });

    it('能整理成任务、又记数字的：图同样看得出高低，不是只有两天', async () => {
      await startAllowingA();
      const draft = exampleDraft('inbox', 'inbox');
      const priced = { ...draft, record: { fields: [...draft.record!.fields, { label: '花多少', type: 'number', unit: '元' }] } };
      const page = (await preview(priced)).find(s => s.type === 'page')!;
      const chart = page.blocks.find((b: any) => b.type === 'chart');
      expect(chart.points.length).toBeGreaterThan(10);
      expect(new Set(chart.points.map((p: any) => p.value)).size).toBeGreaterThan(2);
    });

    it('日期按用户的时区：世界标准时间还是 24 号，上海已经是 25 号', async () => {
      vi.setSystemTime(new Date('2026-12-24T17:00:00Z'));
      await startAllowingA();
      const page = (await preview(exampleDraft('log', 'water'))).find(s => s.type === 'page')!;
      expect(page.blocks[1].items.map((i: any) => i.meta)).toEqual(['2026-12-25', '2026-12-24', '2026-12-23']);
      expect(page.blocks[0]).toMatchObject({ from: '2026-12-12', to: '2026-12-25' });
    });

    it('英文界面用英文', async () => {
      await startAllowingA();
      const scenes = [
        ...await preview(exampleDraft('log', 'water', 'en'), 'en'), ...await preview(exampleDraft('write', 'report', 'en'), 'en'),
        ...await preview(exampleDraft('inbox', 'inbox', 'en'), 'en'),
      ];
      expect(JSON.stringify(scenes)).not.toMatch(/[一-鿿]/);
      expect(scenes[0].card.blocks[0].text).toBe('Saved: Water 2 cups');
    });
  });

  it('混着搭的也能预览：没有的场合不出现；没有例句的那项不编一句话', async () => {
    await startAllowingA();
    const scenes = await preview(WATER_DRAFT);
    expect(scenes.map(s => [s.type, s.ai])).toEqual([['chat', false], ['daily', true], ['page', undefined]]);
    expect(scenes[0]).not.toHaveProperty('alsoAsk');
    expect((await preview({ ...WATER_DRAFT, daily: undefined, page: undefined })).map(s => s.type)).toEqual(['chat']);
    const onlyRecent = { ...WATER_DRAFT, daily: undefined, page: undefined, abilities: [{ action: 'show_recent', example: '这周喝了多少水' }] };
    expect(await preview(onlyRecent)).toMatchObject([{ type: 'chat', say: '这周喝了多少水', card: { blocks: [{ type: 'chart' }, { type: 'text' }] } }]);
  });

  it('Scenario 预览不扣点：五类用途各预览一次，不调模型、不扣点，三张表里没有多出数据', async () => {
    await startAllowingA();
    for (const [purpose, id] of [['log', 'water'], ['log', 'after-work'], ['write', 'report'], ['inbox', 'inbox'], ['remind', 'walk']]) await preview(exampleDraft(purpose, id));
    await preview({ ...exampleDraft('daily', 'line'), daily: { source: 'model', prompt: '写一句打气的话' }, page: undefined });
    expect(model.invoke).not.toHaveBeenCalled();
    expect(credits.hasBalance).not.toHaveBeenCalled();
    expect(credits.consume).not.toHaveBeenCalled();
    const [{ n }] = await ds!.query('SELECT (SELECT count(*) FROM user_plugins) + (SELECT count(*) FROM plugin_records) + (SELECT count(*) FROM plugin_daily_content) AS n');
    expect(Number(n)).toBe(0);
  });

  it('Scenario 保存后自动装上：返回编号，存的是整理过的插件包，目录里是"我建的"、已安装', async () => {
    await startAllowingA();
    const res = await request(ctx!.baseUrl).post('/api/plugins/mine').set(auth(userA)).send(WATER_DRAFT);
    expect(res.status).toBe(201);
    const id: string = res.body.id;
    expect(id).toMatch(/^u-[a-z0-9]{8}$/);
    const [row] = await ds!.query('SELECT package FROM user_plugins WHERE id = $1', [id]);
    expect(row.package).toMatchObject({ version: 1, language: 'zh', record: { fields: [{ key: 'f1', label: '杯数' }] } });
    const list = await request(ctx!.baseUrl).get('/api/plugins').set(auth(userA));
    expect(list.body.find((p: { id: string }) => p.id === id)).toMatchObject({ mine: true, installed: true, needsFix: false });
  });

  it('Scenario 列表里带上提醒：设了的带上几点、哪几天和说的话，列表和详情一样；没设的标明没有', async () => {
    await startAllowingA();
    const remind = { times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '今天喝了几杯水？' };
    const post = (body: object) => request(ctx!.baseUrl).post('/api/plugins/mine').set(auth(userA)).send(body);
    const { id } = (await post({ ...WATER_DRAFT, remind })).body;
    const plain = (await post(WATER_DRAFT)).body.id;
    const get = async (path: string, language = 'zh') =>
      (await request(ctx!.baseUrl).get(`/api/plugins${path}`).set(auth(userA)).set('Accept-Language', language)).body;
    const reminderOf = (list: Array<{ id: string; reminder: unknown }>, which: string) => list.find(p => p.id === which)!.reminder;
    const list = await get('');
    expect(reminderOf(list, id)).toEqual({ ...remind, schedule: '每天 21:00' });
    expect(reminderOf(list, plain)).toBeNull();
    expect((await get(`/${id}`, 'en')).reminder).toEqual({ ...remind, schedule: 'every day at 21:00' });
  });

  it('英文界面新建：插件包的语言是 en', async () => {
    await startAllowingA();
    const draft = {
      name: 'Water', icon: { glyph: 'W', color: '#2563EB' }, intro: 'Log the water you drink',
      record: { fields: [{ label: 'Cups', type: 'number' }] },
      abilities: [{ action: 'add_record', when: 'When the user drinks water' }],
    };
    const res = await request(ctx!.baseUrl).post('/api/plugins/mine').set(auth(userA)).set('Accept-Language', 'en').send(draft);
    expect(res.status).toBe(201);
    const [row] = await ds!.query('SELECT package FROM user_plugins WHERE id = $1', [res.body.id]);
    expect(row.package.language).toBe('en');
  });

  it('不合格：400，message 是第一条原因，issues 指到出错的地方', async () => {
    await startAllowingA();
    const res = await request(ctx!.baseUrl).post('/api/plugins/mine').set(auth(userA)).send({ ...WATER_DRAFT, name: '一二三四五六七八九十一二三' });
    expect(res.status).toBe(400);
    expect(res.body.issues[0].path).toBe('name');
    expect(res.body.message).toBe('名字最多 12 个字符');
  });

  it('Scenario 到 20 个上限：第 21 个返回 400，原因写明上限', async () => {
    await startAllowingA();
    for (let i = 0; i < 20; i++) await insertRecipe(ds!, userA, { version: 1, language: 'zh', name: `插件${i}` });
    const res = await request(ctx!.baseUrl).post('/api/plugins/mine').set(auth(userA)).send(WATER_DRAFT);
    expect(res.status).toBe(400);
    expect(res.body.issues).toEqual([{ path: 'plugins', reason: '最多建 20 个插件' }]);
    expect(res.body.message).toBe('最多建 20 个插件');
  });
});

describe.skipIf(!ds)('POST /api/plugins/mine/try：试写一次', () => {
  const reply = (content: string, outputTokens: number) => new AIMessage({
    content, usage_metadata: { input_tokens: 10, output_tokens: outputTokens, total_tokens: 10 + outputTokens },
  });
  const model = { invoke: vi.fn() };
  const credits = { hasBalance: vi.fn(), consume: vi.fn() };
  const REPORT = { mode: 'write', prompt: '写成三段', material: '改了登录页，修了两个 bug' };
  const tryWrite = (body: object, userId = userA) =>
    request(ctx!.baseUrl).post('/api/plugins/mine/try').set(auth(userId)).send(body);
  const humanText = () => model.invoke.mock.calls[0][0][1].content as string;

  beforeEach(async () => {
    model.invoke.mockReset().mockResolvedValue(reply('本周完成：登录页改版', 120));
    credits.hasBalance.mockReset().mockResolvedValue(true);
    credits.consume.mockReset();
    await start({ allowedUserIds: [userA], model: model as never, credits });
  });

  it('Scenario 试写成功：返回写好的内容，按输出扣一次点，不保存任何东西', async () => {
    const res = await tryWrite(REPORT);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ text: '本周完成：登录页改版' });
    expect(credits.consume.mock.calls).toEqual([[userA, 120, 'plugin']]);
    const [{ n }] = await ds!.query('SELECT (SELECT count(*) FROM user_plugins) + (SELECT count(*) FROM plugin_records) + (SELECT count(*) FROM plugin_daily_content) AS n');
    expect(Number(n)).toBe(0);
  });

  it('给 AI 的和保存后使用时一样：只有要求、给的内容和今天的日期，没有工具；太长的结果写明后面没放下', async () => {
    model.invoke.mockResolvedValue(reply('长'.repeat(2100), 1500));
    const res = await tryWrite(REPORT);
    expect(humanText()).toMatch(/^今天是 \d{4}-\d{2}-\d{2} 星期.\n\n写成三段\n\n—— 材料 ——\n改了登录页，修了两个 bug$/);
    expect(model.invoke.mock.calls[0][0]).toHaveLength(2);
    expect(Object.keys(model.invoke.mock.calls[0][1])).toEqual(['signal']);
    expect(res.body.text).toHaveLength(2000);
    expect(res.body.text).toMatch(/长\n\n（太长了，后面的没放下）$/);
  });

  it('在英文界面试中文插件：带上插件的语言，和真的用起来一样', async () => {
    const res = await request(ctx!.baseUrl).post('/api/plugins/mine/try').set(auth(userA)).set('Accept-Language', 'en').send({ ...REPORT, language: 'zh' });
    expect(res.status).toBe(200);
    expect(humanText()).toMatch(/^今天是 /);
    expect((await tryWrite({ ...REPORT, language: 'fr' })).status).toBe(400);
  });

  it('每天现写的：不带材料', async () => {
    expect((await tryWrite({ mode: 'daily', prompt: '写一句打气的话' })).status).toBe(200);
    expect(humanText()).toMatch(/\n\n写一句打气的话\n\n—— 材料 ——\n$/);
  });

  it('Scenario 试写时点数不够：402，不调模型、不扣点', async () => {
    credits.hasBalance.mockResolvedValue(false);
    const res = await tryWrite(REPORT);
    expect(res.status).toBe(402);
    expect(res.body).toMatchObject({ code: 'INSUFFICIENT_CREDITS', message: '点数不够，充值后才能让 AI 写' });
    expect(model.invoke).not.toHaveBeenCalled();
    expect(credits.consume).not.toHaveBeenCalled();
  });

  it('余额不到 1 点，或者写的时候被别处用掉：扣不成就按点数不够返回 402，不给写好的内容', async () => {
    credits.consume.mockRejectedValue(new Error('INSUFFICIENT_CREDITS'));
    const res = await tryWrite(REPORT);
    expect(res.status).toBe(402);
    expect(res.body).toEqual({ code: 'INSUFFICIENT_CREDITS', message: '点数不够，充值后才能让 AI 写' });
  });

  it('Scenario 试写失败不扣点：502，写明没有扣点', async () => {
    model.invoke.mockRejectedValue(new Error('aborted'));
    const res = await tryWrite(REPORT);
    expect(res.status).toBe(502);
    expect(res.body.message).toBe('这次没写出来，没有扣点。稍后再试');
    expect(credits.consume).not.toHaveBeenCalled();
  });

  it('不能新建插件的用户：403，不调模型', async () => {
    expect((await tryWrite(REPORT, userB)).status).toBe(403);
    expect(model.invoke).not.toHaveBeenCalled();
  });

  it('要求没写、要求或内容太长、类型不对：400，写明原因，不调模型', async () => {
    const reasonOf = async (body: object) => {
      const res = await tryWrite(body);
      expect(res.status).toBe(400);
      return res.body.message;
    };
    expect(await reasonOf({ ...REPORT, prompt: '  ' })).toBe('还没写想让 AI 写什么');
    expect(await reasonOf({ ...REPORT, prompt: '字'.repeat(501) })).toBe('想让 AI 写什么最多 500 个字符');
    expect(await reasonOf({ ...REPORT, material: '字'.repeat(2001) })).toBe('给的内容最多 2000 个字符');
    await reasonOf({ ...REPORT, mode: 'suggest' });
    await reasonOf({ mode: 'write' });
    expect(model.invoke).not.toHaveBeenCalled();
  });
});

describe.skipIf(!ds)('GET/PUT/DELETE /api/plugins/mine/:id（Task 6.3）', () => {
  const createWater = async () => {
    const res = await request(ctx!.baseUrl).post('/api/plugins/mine').set(auth(userA)).send(WATER_DRAFT);
    return res.body.id as string;
  };
  const addRecord = (id: string, data: Record<string, unknown>) =>
    ds!.query(`INSERT INTO plugin_records (user_id, plugin_id, day, data) VALUES ($1, $2, CURRENT_DATE, $3)`, [userA, id, JSON.stringify(data)]);
  const put = (id: string, body: unknown, userId = userA) =>
    request(ctx!.baseUrl).put(`/api/plugins/mine/${id}`).set(auth(userId)).send(body);
  // 编辑时 App 会把 GET 拿到的插件包（字段带 key）改完再整份交回来
  const loaded = async (id: string) =>
    (await request(ctx!.baseUrl).get(`/api/plugins/mine/${id}`).set(auth(userA))).body.package;

  it('GET：主人拿到插件包，hasRecords 跟着记录本走；别人拿到 404', async () => {
    await start({ allowedUserIds: [userA] });
    const id = await createWater();
    const before = await request(ctx!.baseUrl).get(`/api/plugins/mine/${id}`).set(auth(userA));
    expect(before.status).toBe(200);
    expect(before.body).toMatchObject({ id, needsFix: false, hasRecords: false, package: { name: '喝水记录' } });
    await addRecord(id, { f1: 2 });
    const after = await request(ctx!.baseUrl).get(`/api/plugins/mine/${id}`).set(auth(userA));
    expect(after.body.hasRecords).toBe(true);
    const other = await request(ctx!.baseUrl).get(`/api/plugins/mine/${id}`).set(auth(userB));
    expect(other.status).toBe(404);
    expect(other.body.message).toBe('插件不存在');
  });

  it('GET：按例句生成的"什么时候用"不带出来，自己写过的原样给；改了例句再存，"什么时候用"跟着变', async () => {
    await start({ allowedUserIds: [userA] });
    const draft = { ...WATER_DRAFT, abilities: [
      { action: 'add_record', example: '刚喝了两杯水' },
      { action: 'show_recent', when: '用户问最近喝了多少水时', example: '这周喝了多少水' },
    ] };
    const id = (await request(ctx!.baseUrl).post('/api/plugins/mine').set(auth(userA)).send(draft)).body.id as string;
    const stored = async () => (await ds!.query('SELECT package FROM user_plugins WHERE id = $1', [id]))[0].package.abilities;
    expect((await stored())[0].when).toBe('用户说类似"刚喝了两杯水"的话时');

    const pkg = await loaded(id);
    expect(pkg.abilities).toEqual(draft.abilities);

    expect((await put(id, { ...pkg, abilities: [{ ...pkg.abilities[0], example: '喝了一杯水' }, pkg.abilities[1]] })).status).toBe(204);
    expect((await stored()).map((a: { when: string }) => a.when)).toEqual(['用户说类似"喝了一杯水"的话时', '用户问最近喝了多少水时']);
  });

  it('GET：读不出来的插件包也能取出来编辑，needsFix 为真', async () => {
    await start({ allowedUserIds: [userA] });
    const id = await insertRecipe(ds!, userA, { name: '坏了的' });
    const res = await request(ctx!.baseUrl).get(`/api/plugins/mine/${id}`).set(auth(userA));
    expect(res.body).toMatchObject({ id, needsFix: true, package: { name: '坏了的' } });
  });

  it('原来的插件包读不出来、又有记录：删掉第一项再保存，第二项的旧记录还在第二项名下', async () => {
    await start({ allowedUserIds: [userA] });
    const broken = {
      version: 1, language: 'zh', name: '名字长得超过了十二个字的读书记录', icon: { glyph: '书', color: '#2563EB' }, intro: '记读了什么',
      record: { fields: [{ key: 'f1', label: '页数', type: 'number' }, { key: 'f2', label: '书名', type: 'text' }] },
      abilities: [{ action: 'add_record', when: '用户说读了书时' }], page: { show: 'records' },
    };
    const id = await insertRecipe(ds!, userA, broken, { install: true });
    await addRecord(id, { f1: 30, f2: '活着' });
    const res = await put(id, { ...broken, name: '读书', record: { fields: [broken.record.fields[1], { label: '感想', type: 'text' }] } });
    expect(res.status).toBe(204);
    expect((await loaded(id)).record.fields.map((f: { key: string; label: string }) => [f.key, f.label])).toEqual([['f2', '书名'], ['f3', '感想']]);
    const page = await request(ctx!.baseUrl).get(`/api/plugins/${id}/page`).set(auth(userA));
    expect(page.body.blocks.find((b: { type: string }) => b.type === 'card_list').items[0].title).toBe('书名 活着');
  });

  it('PUT：改名字，编号和安装都不变', async () => {
    await start({ allowedUserIds: [userA] });
    const id = await createWater();
    const res = await put(id, { ...(await loaded(id)), name: '喝水打卡' });
    expect(res.status).toBe(204);
    expect((await loaded(id)).name).toBe('喝水打卡');
    const list = await request(ctx!.baseUrl).get('/api/plugins').set(auth(userA));
    expect(list.body.find((p: { id: string }) => p.id === id)).toMatchObject({ name: '喝水打卡', installed: true });
  });

  it('有记录时改字段名字可以：key 不变，旧记录在插件页上显示新名字', async () => {
    await start({ allowedUserIds: [userA] });
    const id = await createWater();
    await addRecord(id, { f1: 3 });
    const pkg = await loaded(id);
    const res = await put(id, { ...pkg, record: { fields: [{ ...pkg.record.fields[0], label: '水量' }] } });
    expect(res.status).toBe(204);
    expect((await loaded(id)).record.fields[0]).toMatchObject({ key: 'f1', label: '水量' });
    const page = await request(ctx!.baseUrl).get(`/api/plugins/${id}/page`).set(auth(userA));
    const list = page.body.blocks.find((b: { type: string }) => b.type === 'card_list');
    expect(list.items[0].title).toBe('水量 3杯');
  });

  it('Scenario 有记录时不能删字段：保存失败，原因说已经有记录的字段不能删', async () => {
    await start({ allowedUserIds: [userA] });
    const id = await createWater();
    await addRecord(id, { f1: 2 });
    const pkg = await loaded(id);
    const res = await put(id, { ...pkg, record: { fields: [{ label: '备注', type: 'text' }] } });
    expect(res.status).toBe(400);
    expect(res.body.issues[0]).toEqual({ path: 'record.fields', reason: '"杯数"已经有记录，不能删除或改类型' });
  });

  it('有记录时不能改字段类型', async () => {
    await start({ allowedUserIds: [userA] });
    const id = await createWater();
    await addRecord(id, { f1: 2 });
    const pkg = await loaded(id);
    const res = await put(id, { ...pkg, record: { fields: [{ key: 'f1', label: '杯数', type: 'text' }] } });
    expect(res.status).toBe(400);
    expect(res.body.issues[0].path).toBe('record.fields.0.type');
  });

  it('有记录时选项只能加：加一个可以，删一个不行', async () => {
    await start({ allowedUserIds: [userA] });
    const meal = {
      ...WATER_DRAFT, name: '三餐', icon: { glyph: '餐', color: '#D97706' }, intro: '记三餐',
      record: { fields: [{ label: '餐次', type: 'choice', options: ['早餐', '午餐', '晚餐'] }] },
      abilities: [{ action: 'add_record', when: '用户说吃了饭时' }],
    };
    const id = (await request(ctx!.baseUrl).post('/api/plugins/mine').set(auth(userA)).send(meal)).body.id as string;
    await addRecord(id, { f1: '早餐' });
    const pkg = await loaded(id);
    const field = pkg.record.fields[0];
    const added = await put(id, { ...pkg, record: { fields: [{ ...field, options: ['早餐', '午餐', '晚餐', '加餐'] }] } });
    expect(added.status).toBe(204);
    const removed = await put(id, { ...pkg, record: { fields: [{ ...field, options: ['早餐', '午餐'] }] } });
    expect(removed.status).toBe(400);
    expect(removed.body.issues[0]).toEqual({ path: 'record.fields.0.options', reason: '"餐次"已经有记录，只能加选项，不能删改' });
  });

  it('没有记录时可以删字段、改类型', async () => {
    await start({ allowedUserIds: [userA] });
    const id = await createWater();
    const pkg = await loaded(id);
    const res = await put(id, { ...pkg, record: { fields: [{ label: '备注', type: 'text' }] } });
    expect(res.status).toBe(204);
    expect((await loaded(id)).record.fields).toEqual([{ key: 'f2', label: '备注', type: 'text' }]);
  });

  it('编辑保持原插件包的语言：英文界面编辑中文插件，包还是中文', async () => {
    await start({ allowedUserIds: [userA] });
    const id = await createWater();
    const res = await request(ctx!.baseUrl).put(`/api/plugins/mine/${id}`).set(auth(userA)).set('Accept-Language', 'en')
      .send({ ...(await loaded(id)), intro: '每天记喝水' });
    expect(res.status).toBe(204);
    expect((await loaded(id)).language).toBe('zh');
  });

  it('PUT：不在白名单 403；别人的编号 404', async () => {
    await start({ allowedUserIds: [userA] });
    const id = await createWater();
    await ctx!.app.close();
    await start({ allowedUserIds: [userB] });
    expect((await put(id, WATER_DRAFT)).status).toBe(403);
    expect((await put(id, WATER_DRAFT, userB)).status).toBe(404);
  });

  it('Scenario 确认后才删（接口这一层）：删掉插件包、安装、记录和每日缓存；不看白名单；别人删 404', async () => {
    await start({ allowedUserIds: [userA] });
    const id = await createWater();
    await addRecord(id, { f1: 2 });
    await ds!.query(`INSERT INTO plugin_daily_content (user_id, plugin_id, day, body, settings_hash) VALUES ($1, $2, CURRENT_DATE, 'x', $3)`, [userA, id, 'h'.repeat(64)]);
    await ctx!.app.close();
    await start({ allowedUserIds: [] });   // 白名单里已经没有 A，照样能删自己的
    expect((await request(ctx!.baseUrl).delete(`/api/plugins/mine/${id}`).set(auth(userB))).status).toBe(404);
    const res = await request(ctx!.baseUrl).delete(`/api/plugins/mine/${id}`).set(auth(userA));
    expect(res.status).toBe(204);
    for (const table of ['user_plugins', 'plugin_installations', 'plugin_records', 'plugin_daily_content']) {
      const column = table === 'user_plugins' ? 'id' : 'plugin_id';
      const [{ n }] = await ds!.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${column} = $1`, [id]);
      expect(n, table).toBe(0);
    }
    expect((await request(ctx!.baseUrl).get(`/api/plugins/${id}`).set(auth(userA))).status).toBe(404);
  });
});

describe.skipIf(!ds)('测试账户跟着主人能不能新建（Task 6.4）', () => {
  // 用户 B 当测试账户；ownerIds 是 test_account.owner_user_ids
  const startAsTestAccount = async (allowedUserIds: string[], ownerIds: string[]) => {
    const owners = { all: () => ownerIds, includes: (id: string) => ownerIds.includes(String(id)) };
    ctx = await createPluginsApp(ds!, [], [{ provide: TestAccountOwners, useValue: owners }], { allowedUserIds });
    await ds!.query('UPDATE users SET is_test = true WHERE id = $1', [userB]);
  };

  it('Scenario 主人能新建，测试账户也能：编号不在白名单里，照样能看到入口、预览、新建、编辑', async () => {
    await startAsTestAccount([userA], [userA]);
    const builder = await request(ctx!.baseUrl).get('/api/plugins/builder').set(auth(userB));
    expect(builder.body.canCreate).toBe(true);
    expect((await request(ctx!.baseUrl).post('/api/plugins/mine/preview').set(auth(userB)).send(WATER_DRAFT)).status).toBe(200);
    const created = await request(ctx!.baseUrl).post('/api/plugins/mine').set(auth(userB)).send(WATER_DRAFT);
    expect(created.status).toBe(201);
    const pkg = (await request(ctx!.baseUrl).get(`/api/plugins/mine/${created.body.id}`).set(auth(userB))).body.package;
    const edited = await request(ctx!.baseUrl).put(`/api/plugins/mine/${created.body.id}`).set(auth(userB)).send({ ...pkg, name: '喝水打卡' });
    expect(edited.status).toBe(204);
  });

  it('Scenario 主人都不能新建：测试账户看不到入口，新建返回无权限', async () => {
    await startAsTestAccount([userA], ['999']);
    const builder = await request(ctx!.baseUrl).get('/api/plugins/builder').set(auth(userB));
    expect(builder.body.canCreate).toBe(false);
    const created = await request(ctx!.baseUrl).post('/api/plugins/mine').set(auth(userB)).send(WATER_DRAFT);
    expect(created.status).toBe(403);
  });

  it('只有测试账户跟着主人走：主人在白名单里，别的普通用户照样不能建', async () => {
    const owners = { all: () => [userA], includes: (id: string) => id === userA };
    ctx = await createPluginsApp(ds!, [], [{ provide: TestAccountOwners, useValue: owners }], { allowedUserIds: [userA] });
    const builder = await request(ctx!.baseUrl).get('/api/plugins/builder').set(auth(userB));
    expect(builder.body.canCreate).toBe(false);
  });
});
