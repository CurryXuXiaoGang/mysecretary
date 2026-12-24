import { describe, it, expect, afterAll, afterEach, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';
import { createPluginsApp, insertRecipe, PLUGINS_ENTITIES, resetPluginsDb, type PluginsAppOptions } from '../testing/plugins-http-fixture';
import { RECIPE_COLORS } from './recipe-package';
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
  it('白名单里的用户：canCreate 为真，拿到四类用途、8 种颜色和上限', async () => {
    await start({ allowedUserIds: [userA] });
    const res = await request(ctx!.baseUrl).get('/api/plugins/builder').set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body.canCreate).toBe(true);
    expect(res.body.purposes.map((p: { id: string }) => p.id)).toEqual(['log', 'daily', 'write', 'inbox']);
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

  it('Scenario 预览不扣点：模型写的地方是占位文字，不调模型、不扣点、不写库', async () => {
    await startAllowingA();
    const res = await request(ctx!.baseUrl).post('/api/plugins/mine/preview').set(auth(userA)).send(WATER_DRAFT);
    expect(res.status).toBe(200);
    expect(res.body.dailyCard).toEqual({ title: '喝水记录', blocks: [{ type: 'text', text: '（AI 会按你的要求写在这里）', copyable: true }] });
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
      '你说"刚喝了两杯水"，它就记一条',
      '用户问最近喝了多少水时：告诉你最近记了什么',
      '每天第一次打开聊天时，给你一张卡片',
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
