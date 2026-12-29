import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { TestAccountOwners } from '../test-account/test-account-owners';
import { createPluginsApp, PLUGINS_ENTITIES, resetPluginsDb } from './testing/plugins-http-fixture';
import { GoalPlanProvider } from './goal-plans/goal-plan.provider';
import { GOAL_PLANS_DIR, loadGoalPlans } from './goal-plans/plan-file';

vi.setConfig({ testTimeout: 30_000 });

const PLAN_ID = 'plan-expression-12w';
const PLAN = loadGoalPlans(GOAL_PLANS_DIR, new Logger('test')).find(p => p.id === PLAN_ID)!;

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);

describe.skipIf(!ds)('换了界面语言，用过的方案仍在插件目录和插件接口里', () => {
  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let userA: string;
  let userB: string;
  let owners: string[] = [];

  beforeAll(async () => {
    ctx = await createPluginsApp(ds!, [new GoalPlanProvider(PLAN)], [
      { provide: TestAccountOwners, useValue: { all: () => owners, includes: (id: string) => owners.includes(id) } },
    ]);
  });
  afterAll(async () => {
    await ctx?.app.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    [userA, userB] = await resetPluginsDb(ds!);
    owners = [];
  });

  const server = () => request(ctx.baseUrl);
  const auth = (id: string) => ({ Authorization: `Bearer ${ctx.tokenFor(id)}` });
  const setEnglish = (id: string) => ds!.query(`UPDATE users SET language = 'en' WHERE id = $1`, [id]);
  const install = (id: string) => server().post(`/api/plugins/${PLAN_ID}/installation`).set(auth(id));
  const uninstall = (id: string) => server().delete(`/api/plugins/${PLAN_ID}/installation`).set(auth(id));
  const listed = async (id: string) => {
    const res = await server().get('/api/plugins').set(auth(id)).set('Accept-Language', 'en');
    expect(res.status).toBe(200);
    return res.body.find((p: { id: string }) => p.id === PLAN_ID) as { name: string; installed: boolean } | undefined;
  };
  const goalWithPlan = (id: string, status = 1) => ds!.query(
    `INSERT INTO tasks (user_id, level, title, period_start, period_end, status, source, plan_id)
     VALUES ($1, 1, '练表达', '2026-01-01', '2026-12-31', $2, 1, $3)`,
    [id, status, PLAN_ID],
  );
  const expectHidden = async (id: string) => {
    expect(await listed(id)).toBeUndefined();
    expect((await server().get(`/api/plugins/${PLAN_ID}`).set(auth(id))).status).toBe(404);
    expect((await server().get(`/api/plugins/${PLAN_ID}/page`).set(auth(id))).status).toBe(404);
    expect((await install(id)).status).toBe(404);
  };

  it('Scenario 换了语言，装着的方案还在：列表里已安装、名字仍是中文，详情和插件页 200', async () => {
    expect((await install(userA)).status).toBe(200);
    await setEnglish(userA);
    expect(await listed(userA)).toMatchObject({ name: PLAN.name, installed: true });
    const detail = await server().get(`/api/plugins/${PLAN_ID}`).set(auth(userA)).set('Accept-Language', 'en');
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({ name: PLAN.name, installed: true });
    const page = await server().get(`/api/plugins/${PLAN_ID}/page`).set(auth(userA)).set('Accept-Language', 'en');
    expect(page.status).toBe(200);
    expect(page.body.title).toBe(PLAN.name);
  });

  it('Scenario 卸载了但目标还记着：列表里有（未安装），能重新安装', async () => {
    await install(userA);
    await goalWithPlan(userA);
    await setEnglish(userA);
    expect((await uninstall(userA)).status).toBe(200);
    expect(await listed(userA)).toMatchObject({ installed: false });
    expect((await install(userA)).status).toBe(200);
    expect(await listed(userA)).toMatchObject({ installed: true });
  });

  it('任务任何状态都算用过：记着它的目标已取消', async () => {
    await goalWithPlan(userA, 3);
    await setEnglish(userA);
    expect(await listed(userA)).toMatchObject({ installed: false });
  });

  it('Scenario 没用过的人按语言看：不在列表，详情、插件页、安装都是 404', async () => {
    await setEnglish(userA);
    await expectHidden(userA);
  });

  it('别的用户装过或记过不算', async () => {
    await install(userB);
    await goalWithPlan(userB);
    await setEnglish(userA);
    await expectHidden(userA);
  });

  it('测试账户：按测试账户自己装过的算', async () => {
    owners = [userA];
    await ds!.query('UPDATE users SET is_test = true WHERE id = $1', [userB]);
    await install(userB);
    await setEnglish(userB);
    expect(await listed(userB)).toMatchObject({ installed: true });
  });

  it('测试账户：主人装过、测试账户没装过，测试账户在 en 下看不到', async () => {
    owners = [userA];
    await ds!.query('UPDATE users SET is_test = true WHERE id = $1', [userB]);
    await install(userA);
    await goalWithPlan(userA);
    await setEnglish(userB);
    await expectHidden(userB);
  });
});
