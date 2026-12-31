import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { createPluginsApp, insertRecipe, PLUGINS_ENTITIES, resetPluginsDb } from '../testing/plugins-http-fixture';
import { FakePluginProvider } from '../testing/fake-plugin';
import { PUSHUPS } from '../testing/pushups';
import { PluginChatBridge, toolNameFor } from '../plugin-chat.bridge';
import { User } from '../../users/entities/user.entity';
import { TestAccountOwners } from '../../test-account/test-account-owners';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);

const OFFICIAL = new FakePluginProvider({ id: 'test-plugin', name: '测试插件' });
const WATER = {
  version: 1, language: 'zh', name: '喝水记录', icon: { glyph: '水', color: '#2563EB' }, intro: '每天记一记喝了几杯水',
  record: { fields: [{ key: 'f1', label: '杯数', type: 'number', unit: '杯' }] },
  abilities: [{ action: 'add_record', when: '用户说喝了水时' }],
  page: { show: 'records' },
};
const DAILY_LINE = {
  version: 1, language: 'zh', name: '每日一句', icon: { glyph: '句', color: '#059669' }, intro: '每天一句话',
  abilities: [], daily: { source: 'pool', pool: ['第一条'], order: 'sequential' },
};

describe.skipIf(!ds)('自建插件接入插件框架（Task 5.2）', () => {
  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let userA: string;
  let userB: string;

  beforeAll(async () => {
    ctx = await createPluginsApp(ds!, [OFFICIAL]);
  });
  afterAll(async () => {
    await ctx?.app.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    [userA, userB] = await resetPluginsDb(ds!);
  });

  const auth = (userId: string) => ({ Authorization: `Bearer ${ctx.tokenFor(userId)}` });

  it('Scenario 目录里同时有两类插件：官方的 mine 为假，自建的类别是 recipe、mine 为真', async () => {
    const id = await insertRecipe(ds!, userA, WATER, { install: true });
    const res = await request(ctx.baseUrl).get('/api/plugins').set(auth(userA));
    expect(res.status).toBe(200);
    const official = res.body.find((p: { id: string }) => p.id === 'test-plugin');
    const water = res.body.find((p: { id: string }) => p.id === id);
    expect(official).toMatchObject({ mine: false, needsFix: false, kind: 'plugin' });
    expect(water).toMatchObject({ name: '喝水记录', kind: 'recipe', mine: true, needsFix: false, installed: true });
  });

  it('Scenario 用同一个编号取详情：内容由插件包生成', async () => {
    const id = await insertRecipe(ds!, userA, WATER);
    const res = await request(ctx.baseUrl).get(`/api/plugins/${id}`).set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, kind: 'recipe', mine: true, installed: false });
    expect(res.body.willDo).toEqual(['用户说喝了水时：记一条']);
    expect(res.body.dataLocation).toBe('你在这个插件里记下的内容存在你的账号里；删除插件时一起删除。');
  });

  it('读不出来的插件包：目录里标"需要修改"，名字从原数据里取，其他插件照常', async () => {
    const waterId = await insertRecipe(ds!, userA, WATER);
    const brokenId = await insertRecipe(ds!, userA, { name: '坏了的', icon: { glyph: '坏', color: '#DC2626' } });
    const errorSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const res = await request(ctx.baseUrl).get('/api/plugins').set(auth(userA));
    errorSpy.mockRestore();
    expect(res.status).toBe(200);
    expect(res.body.find((p: { id: string }) => p.id === brokenId))
      .toMatchObject({ name: '坏了的', icon: { glyph: '坏', color: '#DC2626' }, kind: 'recipe', mine: true, needsFix: true });
    expect(res.body.find((p: { id: string }) => p.id === waterId)).toMatchObject({ needsFix: false });
  });

  it('别人的编号：目录里没有，详情、安装、插件页都返回"插件不存在"', async () => {
    const id = await insertRecipe(ds!, userA, WATER, { install: true });
    const list = await request(ctx.baseUrl).get('/api/plugins').set(auth(userB));
    expect(list.body.map((p: { id: string }) => p.id)).not.toContain(id);
    const detail = await request(ctx.baseUrl).get(`/api/plugins/${id}`).set(auth(userB));
    expect(detail.status).toBe(404);
    expect(detail.body.message).toBe('插件不存在');
    expect((await request(ctx.baseUrl).post(`/api/plugins/${id}/installation`).set(auth(userB))).status).toBe(404);
    expect((await request(ctx.baseUrl).get(`/api/plugins/${id}/page`).set(auth(userB))).status).toBe(404);
  });

  it('装上的自建插件的能力出现在聊天工具里', async () => {
    const id = await insertRecipe(ds!, userA, WATER, { install: true });
    const bridge = ctx.moduleRef.get(PluginChatBridge);
    const user = await ds!.getRepository(User).findOneByOrFail({ id: userA });
    const providers = await bridge.installedFor(user);
    expect(providers.map(p => p.manifest.id)).toContain(id);
    const toolNames = bridge.buildTools(user, providers, [], 'zh').map(t => t.name);
    expect(toolNames).toContain(toolNameFor(id, 'add_record'));
  });

  it('Scenario 六项能力都给：三项本事、收集箱自动多的两项、看计划；只有装着的计划取得到', async () => {
    const id = await insertRecipe(ds!, userA, {
      ...PUSHUPS, record: WATER.record,
      abilities: [{ action: 'add_record', when: '用户说做了几个时' }, { action: 'show_recent', when: '用户问最近时' }, { action: 'suggest_tasks', when: '用户说整理时', prompt: '整理' }],
    }, { install: true });
    await insertRecipe(ds!, userA, WATER, { install: true });
    await insertRecipe(ds!, userA, PUSHUPS); // 建了没装
    const bridge = ctx.moduleRef.get(PluginChatBridge);
    const user = await ds!.getRepository(User).findOneByOrFail({ id: userA });
    const providers = await bridge.installedFor(user);
    const toolNames = bridge.buildTools(user, providers, [], 'zh').map(t => t.name);
    const six = ['add_record', 'show_recent', 'suggest_tasks', 'list_records', 'remove_records', 'view_plan'];
    expect(toolNames).toEqual(expect.arrayContaining(six.map(name => toolNameFor(id, name))));
    expect(providers.flatMap(p => (p.practicePlan ? [p.practicePlan] : []))).toEqual([expect.objectContaining({ id, name: '俯卧撑', start: '开始练俯卧撑' })]);
  });

  it('点一条记录、确认删除：记录真的存在库里，编号来回都对得上', async () => {
    const id = await insertRecipe(ds!, userA, WATER, { install: true });
    await ds!.query(
      `INSERT INTO plugin_records (user_id, plugin_id, day, data) VALUES ($1, $2, CURRENT_DATE - 1, '{"f1": 2}'), ($1, $2, CURRENT_DATE - 2, '{"f1": 3}')`,
      [userA, id],
    );
    const act = async (action: { id: string; payload?: object }) => {
      const res = await request(ctx.baseUrl).post(`/api/plugins/${id}/actions`).set(auth(userA)).send({ action: action.id, payload: action.payload });
      return res.body.page.blocks as any[];
    };
    const shown = (await request(ctx.baseUrl).get(`/api/plugins/${id}/page`).set(auth(userA))).body.blocks as any[];
    const asking = await act(shown.find(b => b.type === 'card_list').items[0].action);
    expect(asking.map(b => b.type)).toEqual(['text', 'chart', 'card_list', 'notice', 'buttons', 'card_list']);
    expect(asking[2].items.map((i: any) => i.title)).toEqual(['杯数 2杯']);
    expect(asking[3].text).toBe('删除这条记录？ 杯数 2杯');
    const left = await act(asking[4].buttons[0].action);
    expect(left.find(b => b.type === 'card_list').items.map((i: any) => i.title)).toEqual(['杯数 3杯']);
  });

  it('每日卡片：有每日卡片的自建插件出一张，没有的不出也不报错', async () => {
    const dailyId = await insertRecipe(ds!, userA, DAILY_LINE, { install: true });
    const waterId = await insertRecipe(ds!, userA, WATER, { install: true });
    const warnSpy = vi.spyOn(Logger.prototype, 'warn');
    const res = await request(ctx.baseUrl).get('/api/plugins/daily-cards').set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      { pluginId: dailyId, pluginName: '每日一句', card: { title: '每日一句', blocks: [{ type: 'text', text: '第一条' }] } },
    ]);
    expect(warnSpy.mock.calls.some(args => String(args[0]).includes(waterId))).toBe(false);
    warnSpy.mockRestore();
  });

  it('测试账户的规则不变：主人能看到的官方插件，测试账户在目录里也能看到；主人的自建插件它看不到', async () => {
    const ownerOnly = new FakePluginProvider({ id: 'owner-only', name: '主人可见', isAvailableToFn: a => a.userId === userA });
    const owners = { all: () => [userA], includes: (id: string) => id === userA };
    const app2 = await createPluginsApp(ds!, [ownerOnly], [{ provide: TestAccountOwners, useValue: owners }]);
    try {
      const recipeId = await insertRecipe(ds!, userA, WATER, { install: true });
      await ds!.query('UPDATE users SET is_test = true WHERE id = $1', [userB]);
      const res = await request(app2.baseUrl).get('/api/plugins').set({ Authorization: `Bearer ${app2.tokenFor(userB)}` });
      expect(res.status).toBe(200);
      const ids = res.body.map((p: { id: string }) => p.id);
      expect(ids).toContain('owner-only');
      expect(ids).not.toContain(recipeId);
    } finally {
      await app2.app.close();
    }
  });
});
