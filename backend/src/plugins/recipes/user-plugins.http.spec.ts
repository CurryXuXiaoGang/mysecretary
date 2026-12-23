import { describe, it, expect, afterAll, afterEach, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';
import { createPluginsApp, insertRecipe, PLUGINS_ENTITIES, resetPluginsDb, type PluginsAppOptions } from '../testing/plugins-http-fixture';
import { RECIPE_COLORS } from './recipe-package';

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
  it('白名单里的用户：canCreate 为真，拿到六个模板、8 种颜色和上限', async () => {
    await start({ allowedUserIds: [userA] });
    const res = await request(ctx!.baseUrl).get('/api/plugins/builder').set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body.canCreate).toBe(true);
    expect(res.body.templates.map((t: { id: string }) => t.id)).toEqual(['checkin', 'log', 'daily_line', 'qa', 'inbox', 'blank']);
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

  it('模板文字跟请求语言走', async () => {
    await start({ allowedUserIds: [userA] });
    const res = await request(ctx!.baseUrl).get('/api/plugins/builder').set(auth(userA)).set('Accept-Language', 'en');
    expect(res.body.templates[0].title).toBe('Check-in book');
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

  it('Scenario 预览不扣点：模型写的地方是占位文字，不调模型、不扣点、不写库', async () => {
    await startAllowingA();
    const res = await request(ctx!.baseUrl).post('/api/plugins/mine/preview').set(auth(userA)).send(WATER_DRAFT);
    expect(res.status).toBe(200);
    expect(res.body.dailyCard).toEqual({ title: '喝水记录', blocks: [{ type: 'text', text: '（这里是模型按你的提示词写的内容）' }] });
    expect(model.invoke).not.toHaveBeenCalled();
    expect(credits.consume).not.toHaveBeenCalled();
    const [{ n }] = await ds!.query('SELECT (SELECT count(*) FROM user_plugins) + (SELECT count(*) FROM plugin_records) + (SELECT count(*) FROM plugin_daily_content) AS n');
    expect(Number(n)).toBe(0);
  });

  it('预览：详情页由插件包生成；插件页是两条示例记录；聊天里的说法有例句用例句、没有用"什么时候用"', async () => {
    await startAllowingA();
    const res = await request(ctx!.baseUrl).post('/api/plugins/mine/preview').set(auth(userA)).send(WATER_DRAFT);
    expect(res.body.detail).toMatchObject({ name: '喝水记录', kind: 'recipe', mine: true });
    expect(res.body.detail.willDo).toEqual([
      '用户说喝了水时：记一条记录',
      '用户问最近喝了多少水时：给你看最近的记录',
      '每天第一次打开聊天页时出一张卡片',
    ]);
    const list = res.body.page.blocks.find((b: { type: string }) => b.type === 'card_list');
    expect(list.items).toHaveLength(2);
    expect(list.items[0].title).toBe('杯数 1杯');
    expect(res.body.examples).toEqual(['刚喝了两杯水', '用户问最近喝了多少水时']);
  });

  it('预览：没有每日卡片时 dailyCard 为 null', async () => {
    await startAllowingA();
    const noDaily = { ...WATER_DRAFT, daily: undefined };   // JSON 里不带 daily
    const res = await request(ctx!.baseUrl).post('/api/plugins/mine/preview').set(auth(userA)).send(noDaily);
    expect(res.status).toBe(200);
    expect(res.body.dailyCard).toBeNull();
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
    expect(res.body.message).toBe('名字要 1–12 个字符');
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
