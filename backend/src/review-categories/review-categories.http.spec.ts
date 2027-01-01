import { describe, it, expect, afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AnalyticsService } from '../analytics/analytics.service';
import { RecordedAnalytics, testAnalytics } from '../analytics/testing/analytics-stub';
import { createAppLogger } from '../app.logger';
import { setupApp } from '../app.setup';
import { CreditService } from '../billing/credit.service';
import { streamed } from '../review-advice/testing/model-stub';
import { TasksService } from '../tasks/tasks.service';
import { seedTask, seedUser, taskRow } from '../tasks/testing/task-seeds';
import { captureLogs } from '../testing/logs';
import { testGuardProvider, tokenFor } from '../testing/session';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { AccountPurgeService } from '../users/account-purge.service';
import { PURGE_ENTITIES } from '../users/testing/purge-entities';
import { REVIEW_CATEGORIES_CHAT_MODEL, type ClassifyInput } from './classify-prompt';
import { ReviewCategoriesModule } from './review-categories.module';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PURGE_ENTITIES);

const MONTH = '2026-12';
/** 替身模型照标题回的分类；没列出来的归「其他」 */
type Answer = { category: string; sub?: string | null; goals?: string[] };

describe.skipIf(!ds)('/review-categories（真库、真登录守卫、真扣点、真任务服务，只有模型是替身）', () => {
  const analytics = new RecordedAnalytics();
  const model = { stream: vi.fn() };
  let app: NestExpressApplication;
  let baseUrl: string;
  let user: string;
  let answers: Record<string, Answer>;

  // 模块照线上的接法整个导入，依赖接不上就起不来；它从别处拿的只有库、配置和使用统计
  class TestInfra {}
  const testingModule = (feature: object = { review_categories: { enabled: true } }) =>
    Test.createTestingModule({
      imports: [
        {
          module: TestInfra,
          global: true,
          providers: [
            { provide: DataSource, useValue: ds },
            { provide: ConfigService, useValue: new ConfigService({ app: { mode: 'dev_test' }, deepseek: { api_key: 'k' }, ...feature }) },
            { provide: AnalyticsService, useValue: analytics.asService() },
          ],
          exports: [DataSource, ConfigService, AnalyticsService],
        },
        ReviewCategoriesModule,
      ],
      providers: [testGuardProvider(ds!)],
    });

  beforeAll(async () => {
    const moduleRef = await testingModule().overrideProvider(REVIEW_CATEGORIES_CHAT_MODEL).useValue(model).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: createAppLogger({ LOG_FORMAT: 'json' }) });
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
  });
  afterAll(async () => {
    await app?.close();
    await destroyTestDataSource(ds);
  });

  const inputOf = (call: number): ClassifyInput => JSON.parse((model.stream.mock.calls[call][0] as Array<{ content: string }>)[1].content);
  /** 照 answers 回；goals 里写的是目标标题，换成这次给它的序号 */
  const replyTo = (messages: Array<{ content: string }>) => {
    const input: ClassifyInput = JSON.parse(messages[1].content);
    return JSON.stringify(input.items.map(({ n, title }) => {
      const { category, sub = null, goals = [] } = answers[title] ?? { category: 'other' };
      return { n, category, sub, goals: goals.map((name) => input.goals.find((goal) => goal.title === name)?.g ?? 99) };
    }));
  };

  const setBalance = (milliPoints: number, id = user) =>
    ds!.query('INSERT INTO user_credits (user_id, balance) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET balance = $2', [id, milliPoints]);

  beforeEach(async () => {
    await ds!.query(`TRUNCATE ${ds!.entityMetadatas.map((m) => m.tableName).join(', ')} RESTART IDENTITY CASCADE`);
    user = await seedUser(ds!);
    await setBalance(50_000);
    answers = { 跑步: { category: 'health', sub: '运动' }, 读书: { category: 'growth' }, 写周报: { category: 'work' } };
    model.stream.mockReset();
    model.stream.mockImplementation(async (messages) => streamed(replyTo(messages), 120));
    analytics.events = [];
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** 一件打了勾的日级任务；默认没起止时间、时长 30 分钟 */
  async function done(title: string, date = '2026-12-10', over: Record<string, unknown> = {}, owner = user): Promise<string> {
    const { min = 30, goal_id = null, original_date = null, ...rest } = over;
    const task = await seedTask(ds!, owner, { title, period_start: date, period_end: date, status: 2, start_time: null, end_time: null, ...rest });
    await ds!.query('UPDATE tasks SET estimated_duration_min = $2, goal_id = $3, original_date = $4 WHERE id = $1', [task.id, min, goal_id, original_date]);
    return String(task.id);
  }
  const goal = async (title: string, level = 2, start = '2026-12-01', end = '2026-12-31', over: Record<string, unknown> = {}, owner = user) =>
    String((await seedTask(ds!, owner, { title, level, period_start: start, period_end: end, start_time: null, end_time: null, ...over })).id);

  const auth = (id = user) => ({ Authorization: `Bearer ${tokenFor(id)}` });
  const get = (period: unknown = MONTH, headers: Record<string, string> = {}) =>
    request(baseUrl).get('/api/review-categories').query({ period: period as string }).set({ ...auth(), ...headers });
  const view = async (period = MONTH) => (await get(period)).body;
  const classify = async (period: unknown = MONTH, headers: Record<string, string> = {}) =>
    request(baseUrl).post('/api/review-categories/classify').set({ ...auth(), ...headers }).send({ period });
  const relabel = async (body: object, id = user) => request(baseUrl).put('/api/review-categories/label').set(auth(id)).send(body);
  const judge = async (body: object, id = user) => request(baseUrl).post('/api/review-categories/goal').set(auth(id)).send(body);

  const balance = async () => Number((await ds!.query('SELECT balance FROM user_credits WHERE user_id = $1', [user]))[0].balance);
  const labels = () => ds!.query('SELECT user_id, major, sub, by_user FROM review_labels ORDER BY major, sub');
  const claims = () => ds!.query('SELECT * FROM review_label_claims');
  const titles = (groups: Array<{ items: Array<{ title: string }> }>) => groups.flatMap((g) => g.items.map((i) => i.title));

  describe('看', () => {
    it('没归类时：同名合一行，去掉逾期前缀，时间按时长、起止时间算，没写的只计件数', async () => {
      const a = await done('跑步', '2026-12-01', { min: 40 });
      const b = await done('[2026-12-01未完成]  跑步 ', '2026-12-05', { min: null, start_time: '23:30', end_time: '00:15' });
      const c = await done('读书', '2026-12-06', { min: null });

      const res = await get();

      expect(res.status).toBe(200);
      const items = [
        { title: '跑步', count: 2, minutes: 85, major: null, sub: null, taskIds: [a, b], goal: null, goalCount: 0, sameName: 2 },
        { title: '读书', count: 1, minutes: 0, major: null, sub: null, taskIds: [c], goal: null, goalCount: 0, sameName: 1 },
      ];
      const groups = [{ major: null, count: 3, minutes: 85, items }];
      expect(res.body).toEqual({
        period: MONTH, total: { count: 3, minutes: 85, untimed: 1 }, pending: 3, estimatedPoints: 1, shared: 0,
        goals: [], others: groups, categories: groups, subs: {}, majors: [],
      });
      expect(model.stream).not.toHaveBeenCalled();
    });

    it('没打勾、取消的、别的期、别人的和目标本身都不算；延期过的按最初定的那天算', async () => {
      await done('没打勾', '2026-12-10', { status: 1 });
      await done('取消了', '2026-12-10', { status: 3 });
      await done('十一月的', '2026-11-30');
      await done('延到一月的', '2027-01-02', { original_date: '2026-12-31' });
      await done('别人的', '2026-12-10', {}, await seedUser(ds!));
      await goal('打了勾的目标', 2, '2026-12-01', '2026-12-31', { status: 2 });

      const body = await view();

      expect(titles(body.categories)).toEqual(['延到一月的']);
      await classify();
      expect(inputOf(0).items.map((i) => i.title)).toEqual(['延到一月的']);
    });

    it('周和月对得上', async () => {
      for (const date of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-14', '2026-12-15', '2026-12-16']) await done('跑步', date, { min: 25 });

      const [w1, w2, month] = [await view('2026W50'), await view('2026W51'), await view()];

      expect(w1.total.count + w2.total.count).toBe(month.total.count);
      expect(w1.total.minutes + w2.total.minutes).toBe(month.total.minutes);
      expect(month.total).toEqual({ count: 6, minutes: 150, untimed: 0 });
    });

    it('周期编号写错 400', async () => {
      expect((await get('2026-13')).status).toBe(400);
      expect((await classify('abc')).status).toBe(400);
    });

    it('拆出来的事和归过来的事：按看的周期，取链上不超过这个周期的最大目标', async () => {
      const year = await goal('身体好一点', 1, '2026-01-01', '2026-12-31');
      const month = await goal('减肥', 2, '2026-12-01', '2026-12-31', { parent_id: year });
      const week = await goal('这周跑三次', 3, '2026-12-07', '2026-12-13', { parent_id: month });
      await done('跑步', '2026-12-08', { parent_id: week });
      await done('游泳', '2026-12-09', { goal_id: week, min: 60 });
      const shown = async (period: string) => (await view(period)).goals.map((g: { goalId: string; count: number }) => [g.goalId, g.count]);

      expect(await shown('2026W50')).toEqual([[week, 2]]);
      expect(await shown(MONTH)).toEqual([[month, 2]]);
      expect(await shown('2026-Q4')).toEqual([[month, 2]]);
      expect(await shown('2026')).toEqual([[year, 2]]);
      expect((await view()).goals[0]).toMatchObject({
        title: '减肥', level: 2, minutes: 90,
        items: [
          { title: '游泳', goal: { goalId: month, title: '减肥', guessed: false } },
          { title: '跑步', goal: { goalId: month, title: '减肥', guessed: false } },
        ],
      });

      // 取消的不算在链上
      await ds!.query('UPDATE tasks SET status = 3 WHERE id = $1', [year]);
      expect(await shown('2026')).toEqual([[month, 2]]);
    });

    it('链上的目标都比看的周期大时，取最近的那个', async () => {
      const year = await goal('身体好一点', 1, '2026-01-01', '2026-12-31');
      const month = await goal('减肥', 2, '2026-12-01', '2026-12-31', { parent_id: year });
      await done('跑步', '2026-12-08', { goal_id: month });

      expect((await view('2026W50')).goals.map((g: { goalId: string }) => g.goalId)).toEqual([month]);
    });

    it('sameName 是这个名字历来打过勾的件数', async () => {
      await done('跑步', '2026-12-01');
      await done('[2026-10-01 not done] 跑步', '2026-10-02');
      await done('跑步', '2027-03-01');
      await done('跑步', '2026-12-02', { status: 1 });
      await done('跑步', '2026-12-02', {}, await seedUser(ds!));

      expect((await view()).categories[0].items[0]).toMatchObject({ count: 1, sameName: 3 });
    });

    it('目标大的在前，同级时间多的在前；指着别人的目标或删掉的目标算没归', async () => {
      const short = await goal('读书月', 2);
      const long = await goal('健身月', 2);
      const year = await goal('年目标', 1, '2026-01-01', '2026-12-31');
      const theirs = await goal('别人的目标', 2, '2026-12-01', '2026-12-31', {}, await seedUser(ds!));
      await done('读书', '2026-12-08', { goal_id: short, min: 10 });
      await done('跑步', '2026-12-08', { goal_id: long, min: 90 });
      await done('复盘', '2026-12-08', { goal_id: year, min: 5 });
      await done('偷看', '2026-12-08', { goal_id: theirs });
      await done('没了', '2026-12-08', { goal_id: '999999' });

      const body = await view();

      expect(body.goals.map((g: { title: string }) => g.title)).toEqual(['年目标', '健身月', '读书月']);
      expect(titles(body.others).sort()).toEqual(['偷看', '没了']);
      expect(JSON.stringify(body)).not.toContain('别人的目标');
    });
  });

  describe('归类', () => {
    it('归好存下来、按输出扣点；按固定顺序分大类，小类聚在一起', async () => {
      answers = {
        跑步: { category: 'health', sub: '运动' }, 游泳: { category: 'health', sub: '运动' },
        体检: { category: 'health', sub: '看病' }, 牙医: { category: 'health' }, 读书: { category: 'growth' },
      };
      await done('读书', '2026-12-02');
      await done('跑步', '2026-12-03', { min: 20 });
      await done('体检', '2026-12-04', { min: 30 });
      await done('游泳', '2026-12-05', { min: 15 });
      await done('牙医', '2026-12-06', { min: 90 });

      const res = await classify();

      expect(res.status).toBe(200);
      expect(res.body.pending).toBe(0);
      expect(res.body.categories.map((g: { major: string }) => g.major)).toEqual(['growth', 'health']);
      // 「运动」一共 35 分钟，排在 30 分钟的「看病」前面；没有小类的在最后
      expect(res.body.categories[1].items.map((i: { title: string }) => i.title)).toEqual(['跑步', '游泳', '体检', '牙医']);
      expect(res.body.others[1].items.map((i: { title: string }) => i.title)).toEqual(['牙医', '体检', '跑步', '游泳']);
      expect(res.body.subs).toEqual({ health: expect.arrayContaining(['运动', '看病']) });
      expect(await balance()).toBe(49_000);
      expect(analytics.list()).toEqual([['credits_charged', { millipoints: 1000, kind: 'review' }]]);
      expect(await claims()).toEqual([]);
      expect(await view()).toEqual(res.body);
    });

    it('发给模型的只有标题、这些事日期重叠的目标和已有小类，没有编号、日期、备注', async () => {
      const g = await goal('减肥', 1, '2026-01-01', '2026-12-31');
      await goal('十月的目标', 2, '2026-10-01', '2026-10-31');
      await goal('取消的目标', 2, '2026-12-01', '2026-12-31', { status: 3 });
      await goal('子目标', 2, '2026-12-01', '2026-12-31', { parent_id: g });
      await goal('别人的目标', 2, '2026-12-01', '2026-12-31', {}, await seedUser(ds!));
      await goal('没有事落在里面', 3, '2026-12-28', '2027-01-03');
      const a = await done('跑步', '2026-12-10', { start_time: '07:00', end_time: '08:00' });
      await ds!.query(`UPDATE tasks SET description = '备注里的话' WHERE id = $1`, [a]);

      await classify();

      expect(inputOf(0)).toEqual({
        goals: [{ g: 1, title: '减肥', level: 'year' }, { g: 2, title: '子目标', level: 'month' }],
        items: [{ n: 1, title: '跑步', goals: [1, 2] }],
        subs: {},
        majors: [],
      });
    });

    it('同名只问一次：归过的名字之后直接带着分类', async () => {
      await done('跑步', '2026-12-01');
      await classify();
      await done('跑步', '2026-12-20');

      const body = await view();

      expect(body.pending).toBe(0);
      expect(body.categories).toEqual([expect.objectContaining({ major: 'health', count: 2 })]);
      expect((await classify()).status).toBe(200);
      expect(model.stream).toHaveBeenCalledTimes(1);
      expect(await balance()).toBe(49_000);
    });

    it('大小写和空白不同的算同一个名字', async () => {
      await done('Morning  Run', '2026-12-01');
      await done('morning run', '2026-12-02');

      await classify();

      expect(inputOf(0).items).toHaveLength(1);
      expect(await labels()).toHaveLength(1);
    });

    it('一次最多 40 个名字，归好的立即存着，下一次只归剩下的', async () => {
      for (let i = 0; i < 45; i++) await done(`事情${i}`);
      await done('事情0', '2026-12-11');

      expect((await view()).estimatedPoints).toBe(2);
      const first = await classify();
      expect(first.body.estimatedPoints).toBe(1);

      expect(inputOf(0).items).toHaveLength(40);
      expect(first.body.pending).toBe(5);
      expect(await labels()).toHaveLength(40);

      const second = await classify();

      expect(inputOf(1).items).toHaveLength(5);
      expect(second.body.pending).toBe(0);
      expect(second.body.estimatedPoints).toBe(0);
      expect(await balance()).toBe(48_000);
    });

    it('候选目标合起来超过 60 个时分批', async () => {
      for (let i = 0; i < 31; i++) await goal(`上旬目标${i}`, 3, '2026-12-01', '2026-12-05');
      for (let i = 0; i < 31; i++) await goal(`下旬目标${i}`, 3, '2026-12-20', '2026-12-25');
      await done('跑步', '2026-12-02');
      await done('读书', '2026-12-22');
      expect((await view()).estimatedPoints).toBe(2);

      const first = await classify();

      expect(inputOf(0).items.map((i) => i.title)).toEqual(['跑步']);
      expect(inputOf(0).goals).toHaveLength(31);
      expect([first.body.pending, first.body.estimatedPoints]).toEqual([1, 1]);
      expect((await classify()).body.pending).toBe(0);
    });

    it('一个名字就超过 60 个时只给最大的 60 个，但都记作问过，不会一直重问', async () => {
      await goal('年目标', 1, '2026-01-01', '2026-12-31');
      for (let i = 0; i < 64; i++) await goal(`周目标${i}`, 3, '2026-12-07', '2026-12-13');
      await done('跑步', '2026-12-08');

      const res = await classify();

      expect(inputOf(0).goals).toHaveLength(60);
      expect(inputOf(0).goals[0]).toEqual({ g: 1, title: '年目标', level: 'year' });
      expect([res.body.pending, res.body.estimatedPoints]).toEqual([0, 0]);
      const [{ asked }] = await ds!.query('SELECT jsonb_array_length(asked_goal_ids) AS asked FROM review_labels');
      expect(asked).toBe(65);
    });

    it('几个名字都超过 60 个时合在一批：按实际发出去的算', async () => {
      await goal('年目标', 1, '2026-01-01', '2026-12-31');
      for (let i = 0; i < 64; i++) await goal(`周目标${i}`, 3, '2026-12-07', '2026-12-13');
      await done('跑步', '2026-12-08');
      await done('读书', '2026-12-08');
      expect((await view()).estimatedPoints).toBe(1);

      const res = await classify();

      expect(inputOf(0).items).toHaveLength(2);
      expect(inputOf(0).goals).toHaveLength(60);
      expect(res.body.pending).toBe(0);
    });

    it('扣了点以后占位没了：记一条错误日志', async () => {
      await done('跑步');
      const credits = app.get(CreditService, { strict: false });
      const consume = credits.consume.bind(credits);
      vi.spyOn(credits, 'consume').mockImplementationOnce(async (...args) => {
        await consume(...args);
        await ds!.query('DELETE FROM review_label_claims');
      });
      const logs = captureLogs();

      const res = await classify().finally(() => logs.restore());

      expect(res.status).toBe(200);
      expect(res.body.pending).toBe(1);
      expect(logs.records().filter((r) => r.level === 'error').map((r) => r.message)).toEqual([
        `扣了点，分类没存上 user=${user}：占位已经不在了`,
      ]);
      expect(logs.lines().join('\n')).not.toContain('跑步');
    });

    it('模型漏掉的名字不存，留着待归类', async () => {
      await done('跑步');
      await done('读书');
      model.stream.mockImplementation(async () => streamed('[{"n":1,"category":"health"}]', 120));

      const res = await classify();

      expect(res.body.pending).toBe(1);
      expect(await labels()).toHaveLength(1);
      expect(await balance()).toBe(49_000);
    });

    it('没有打勾的事：不调模型、不扣点', async () => {
      const res = await classify();

      expect(res.status).toBe(200);
      expect(res.body.total.count).toBe(0);
      expect(model.stream).not.toHaveBeenCalled();
      expect(await balance()).toBe(50_000);
    });

    it('每个大类模型起的小类最多 6 个，同一批里新加的也算；已有的照用', async () => {
      await done('旧的', '2026-12-01');
      answers = { 旧的: { category: 'health', sub: '小类0' } };
      await classify();
      for (let i = 1; i <= 7; i++) {
        await done(`新的${i}`);
        answers[`新的${i}`] = { category: 'health', sub: `小类${i}` };
      }
      await done('再来');
      answers['再来'] = { category: 'health', sub: '小类0' };

      const res = await classify();

      expect(res.body.subs.health).toHaveLength(6);
      const sub = (title: string) => res.body.categories[0].items.find((i: { title: string }) => i.title === title).sub;
      expect([sub('新的5'), sub('新的6'), sub('新的7'), sub('再来')]).toEqual(['小类5', null, null, '小类0']);
    });

    it('点数不够 402，不调模型', async () => {
      await done('跑步');
      await setBalance(0);

      const res = await classify();

      expect(res.status).toBe(402);
      expect(res.body).toMatchObject({ code: 'INSUFFICIENT_CREDITS', message: expect.any(String) });
      expect(model.stream).not.toHaveBeenCalled();
      expect(await claims()).toEqual([]);
    });

    it('余额不到 1 点：402，不调模型', async () => {
      await done('跑步');
      await setBalance(999);

      expect((await classify()).status).toBe(402);
      expect(model.stream).not.toHaveBeenCalled();
      expect(await claims()).toEqual([]);
    });

    it('余额不到这一批要扣的：402，什么都不存', async () => {
      await done('跑步');
      await setBalance(1000);
      model.stream.mockImplementation(async (messages) => streamed(replyTo(messages), 9000));

      expect((await classify()).status).toBe(402);
      expect(await labels()).toEqual([]);
      expect(await claims()).toEqual([]);
      expect(await balance()).toBe(1000);
    });

    it.each([
      ['模型出错', async () => { throw new Error('跑步 是什么'); }],
      ['模型超时', async () => { throw new DOMException('timeout', 'TimeoutError'); }],
      ['没写完', async () => streamed('[{"n":1,"category":"health"}', 120, 'length')],
      ['解析不出东西', async () => streamed('这些我分不了：跑步', 120)],
      ['大类全不在清单里', async () => streamed('[{"n":1,"category":"sport"}]', 120)],
    ])('%s：502，不扣点、不存，占位放掉，日志里没有标题', async (_name, reply) => {
      await done('跑步');
      model.stream.mockImplementation(reply);
      const logs = captureLogs();

      const res = await classify().finally(() => logs.restore());

      expect(res.status).toBe(502);
      expect(res.body.message).toEqual(expect.any(String));
      expect(logs.lines().join('\n')).not.toContain('跑步');
      expect(await balance()).toBe(50_000);
      expect(await labels()).toEqual([]);
      expect(await claims()).toEqual([]);
    });

    it('两个同时点：只归一次、只扣一次，另一个 409', async () => {
      await done('跑步');
      let release!: () => void;
      model.stream.mockImplementationOnce(async (messages) => {
        await new Promise<void>((resolve) => { release = resolve; });
        return streamed(replyTo(messages), 120);
      });

      const first = classify();
      await vi.waitFor(() => expect(model.stream).toHaveBeenCalledTimes(1), 5_000);
      const second = await classify();
      release();

      expect(second.status).toBe(409);
      expect((await first).status).toBe(200);
      expect(await balance()).toBe(49_000);
      expect(await ds!.query('SELECT count(*)::int AS n FROM credit_transactions')).toEqual([{ n: 1 }]);
    });

    it('超过 2 分钟的占位算失效', async () => {
      await done('跑步');
      await ds!.query(`INSERT INTO review_label_claims (user_id, claimed_at) VALUES ($1, now() - interval '3 minutes')`, [user]);

      expect((await classify()).status).toBe(200);
    });

    it('写完时占位已经不在了（账号被清掉）：不扣点、不存', async () => {
      await done('跑步');
      model.stream.mockImplementation(async (messages) => {
        await ds!.query('DELETE FROM review_label_claims');
        return streamed(replyTo(messages), 120);
      });

      expect((await classify()).status).toBe(502);
      expect(await balance()).toBe(50_000);
      expect(await labels()).toEqual([]);
    });
  });

  describe('猜的目标', () => {
    it('模型说对得上的记着，读的时候标成猜的，任务不动；哪一级跟着看的周期走', async () => {
      const month = await goal('十二月瘦三斤');
      const year = await goal('减肥', 1, '2026-01-01', '2026-12-31');
      answers = { 跑步: { category: 'health', goals: ['十二月瘦三斤', '减肥'] } };
      const task = await done('跑步');

      const res = await classify();

      expect(res.body.goals).toEqual([expect.objectContaining({ goalId: month })]);
      expect(res.body.goals[0].items[0].goal).toEqual({ goalId: month, title: '十二月瘦三斤', guessed: true });
      expect(res.body.others).toEqual([]);
      expect(res.body.categories[0].items[0].goal.guessed).toBe(true);
      expect((await taskRow(ds!, task)).goal_id).toBeNull();
      expect((await view('2026')).goals[0].goalId).toBe(year);

      await ds!.query('UPDATE tasks SET status = 3 WHERE id = $1', [month]);
      expect((await view()).goals[0].goalId).toBe(year);
    });

    it('猜中小目标时，它的上级也算上；否掉的上级不再显示', async () => {
      const year = await goal('身体好一点', 1, '2026-01-01', '2026-12-31');
      const month = await goal('减肥', 2, '2026-12-01', '2026-12-31', { parent_id: year });
      answers = { 跑步: { category: 'health', goals: ['减肥'] } };
      const id = await done('跑步');
      await classify();

      expect((await view('2026')).goals[0].items[0].goal).toEqual({ goalId: year, title: '身体好一点', guessed: true });
      await judge({ taskIds: [id], goalId: year, accept: false });
      expect((await view('2026')).goals[0].goalId).toBe(month);
    });

    it('已经猜中了盖得住它的目标，之后新建目标不重问', async () => {
      await goal('减肥');
      answers = { 跑步: { category: 'health', goals: ['减肥'] } };
      await done('跑步');
      await classify();

      await goal('读书月');

      expect((await view()).pending).toBe(0);
    });

    it('模型编了一个目标：按没对上处理', async () => {
      await goal('减肥');
      answers = { 跑步: { category: 'health', goals: ['不存在的'] } };
      await done('跑步');

      const res = await classify();

      expect(res.body.goals).toEqual([]);
      expect(res.body.pending).toBe(0);
    });

    it('任务自己有归属的以自己的为准', async () => {
      const own = await goal('陪家人');
      await goal('减肥', 1, '2026-01-01', '2026-12-31');
      answers = { 跑步: { category: 'health', goals: ['减肥'] } };
      await done('跑步', '2026-12-01');
      await done('跑步', '2026-12-02', { goal_id: own });

      const res = await classify();

      const goalOf = res.body.goals.map((g: { title: string; items: Array<{ goal: { guessed: boolean } }> }) => [g.title, g.items[0].goal.guessed]);
      expect(goalOf).toEqual([['减肥', true], ['陪家人', false]]);
      // 按分类看：猜的和自己归的分两行，点「对」只带猜的那几件
      expect(res.body.categories[0].items).toHaveLength(2);
    });

    it('从已取消目标拆出来、挂不上的事：不猜也不问目标', async () => {
      const cancelled = await goal('放弃的', 2, '2026-12-01', '2026-12-31', { status: 3 });
      await goal('减肥', 1, '2026-01-01', '2026-12-31');
      await done('跑步', '2026-12-10', { parent_id: cancelled });

      const res = await classify();

      expect(inputOf(0).items[0].goals).toEqual([]);
      expect(res.body.pending).toBe(0);
    });

    it('之后新建了盖得住它的目标：重新算作待归类，原来的大类不被覆盖', async () => {
      await done('跑步');
      await classify();
      await goal('减肥');
      answers = { 跑步: { category: 'work', sub: '别的', goals: ['减肥'] } };
      expect((await view()).pending).toBe(1);

      const res = await classify();

      expect(res.body.pending).toBe(0);
      expect(res.body.categories[0]).toMatchObject({ major: 'health' });
      expect(res.body.goals[0].items[0]).toMatchObject({ major: 'health', sub: '运动', goal: { guessed: true } });
    });

    it('从问过的目标拆出来的小目标不触发重问，另立的新目标才触发', async () => {
      const month = await goal('减肥');
      await done('跑步', '2026-12-10');
      await classify();

      const week = await goal('这周跑三次', 3, '2026-12-07', '2026-12-13', { parent_id: month });
      await goal('周四跑', 3, '2026-12-07', '2026-12-13', { parent_id: week });
      expect((await view()).pending).toBe(0);

      await goal('读书月');
      expect((await view()).pending).toBe(1);
    });

    it('认可：这些任务归到目标，一次记成一批、可撤销', async () => {
      const target = await goal('减肥');
      answers = { 跑步: { category: 'health', goals: ['减肥'] } };
      const ids = [await done('跑步', '2026-12-01'), await done('跑步', '2026-12-02'), await done('跑步', '2026-12-03')];
      await classify();

      const res = await judge({ taskIds: ids, goalId: target, accept: true });

      expect([res.status, res.body]).toEqual([200, { success: true }]);
      for (const id of ids) expect(String((await taskRow(ds!, id)).goal_id)).toBe(target);
      expect((await view()).goals[0].items[0]).toMatchObject({ count: 3, goal: { goalId: target, guessed: false } });
      expect(await ds!.query('SELECT count(*)::int AS n FROM task_undo_batches')).toEqual([{ n: 1 }]);

      await app.get(TasksService, { strict: false }).undoLastChange(user);
      for (const id of ids) expect((await taskRow(ds!, id)).goal_id).toBeNull();
    });

    it('否掉：任务不动，同名的事不再猜这个目标', async () => {
      const target = await goal('减肥');
      answers = { 跑步: { category: 'health', goals: ['减肥'] } };
      const id = await done('跑步', '2026-12-01');
      await classify();

      expect((await judge({ taskIds: [id], goalId: target, accept: false })).status).toBe(200);
      await done('跑步', '2026-12-05');

      const body = await view();
      expect(body.goals).toEqual([]);
      expect(body.pending).toBe(0);
      expect((await taskRow(ds!, id)).goal_id).toBeNull();
      expect(await ds!.query('SELECT rejected_goal_ids FROM review_labels')).toEqual([{ rejected_goal_ids: [target] }]);
    });

    it('认可、否掉：别人的任务 404，别人的目标、取消的目标、拆出来的任务、写错的请求 400，什么都不改', async () => {
      const stranger = await seedUser(ds!);
      const target = await goal('减肥');
      const theirGoal = await goal('别人的', 2, '2026-12-01', '2026-12-31', {}, stranger);
      const theirTask = await done('别人的事', '2026-12-01', {}, stranger);
      const cancelled = await goal('取消的', 2, '2026-12-01', '2026-12-31', { status: 3 });
      const mine = await done('跑步');

      for (const accept of [true, false]) {
        const status = async (body: object) => (await judge({ accept, ...body })).status;
        expect(await status({ taskIds: [mine, theirTask], goalId: target })).toBe(404);
        expect(await status({ taskIds: [mine, '999999'], goalId: target })).toBe(404);
        expect(await status({ taskIds: [mine], goalId: theirGoal })).toBe(400);
        expect(await status({ taskIds: [mine], goalId: cancelled })).toBe(400);
        expect(await status({ taskIds: [mine], goalId: mine })).toBe(400);
        expect(await status({ taskIds: [target], goalId: target })).toBe(400);
        expect(await status({ taskIds: [], goalId: target })).toBe(400);
        expect(await status({ taskIds: Array(3001).fill(mine), goalId: target })).toBe(400);
        expect(await status({ taskIds: ['x'], goalId: target })).toBe(400);
        expect(await status({ taskIds: [mine], goalId: 'x' })).toBe(400);
      }
      expect((await judge({ taskIds: [mine], goalId: target })).status).toBe(400);
      expect((await taskRow(ds!, mine)).goal_id).toBeNull();
      expect((await taskRow(ds!, theirTask)).goal_id).toBeNull();
    });

    it('一次最多 3000 个任务', async () => {
      const target = await goal('减肥');
      const id = await done('跑步');

      expect((await judge({ taskIds: Array(3000).fill(id), goalId: target, accept: true })).status).toBe(200);
      expect((await judge({ taskIds: Array(3001).fill(id), goalId: target, accept: true })).status).toBe(400);
    });
  });

  describe('一件事算在几个目标里', () => {
    const addGoals = (id: string, goals: string[]) => ds!.query('UPDATE tasks SET goal_ids = $2 WHERE id = $1', [id, goals]);

    it('每个目标下都出现、时间算全部；总数不重复，写 shared，每行带 goalCount 和第一个目标', async () => {
      const source = await goal('每周运动', 3, '2026-12-07', '2026-12-13');
      const diet = await goal('减重');
      const swim = await done('游泳', '2026-12-08', { parent_id: source, min: 60 });
      await addGoals(swim, [diet]);
      await done('跑步', '2026-12-08', { goal_id: diet });

      const body = await view('2026W50');

      expect(body.total).toMatchObject({ count: 2, minutes: 90 });
      expect(body.shared).toBe(1);
      expect(body.goals.map((g: { goalId: string; count: number; minutes: number }) => [g.goalId, g.count, g.minutes]))
        .toEqual([[diet, 2, 90], [source, 1, 60]]);
      expect(body.others).toEqual([]);
      expect(body.categories[0].items.map((i: { title: string; goal: { goalId: string }; goalCount: number }) => [i.title, i.goal.goalId, i.goalCount]))
        .toEqual([['游泳', source, 2], ['跑步', diet, 1]]);
    });

    it('两个归属沿上级链落到同一个目标：只出现一次，不算 shared', async () => {
      const month = await goal('减肥');
      const week = await goal('这周跑', 3, '2026-12-07', '2026-12-13', { parent_id: month });
      const id = await done('跑步', '2026-12-08', { parent_id: week });
      await addGoals(id, [month]);

      const body = await view();

      expect(body.shared).toBe(0);
      expect(body.goals).toEqual([expect.objectContaining({ goalId: month, count: 1 })]);
      expect((await view('2026W50')).shared).toBe(1);
    });

    it('合在一行的几件目标不一样：这一行不写目标', async () => {
      const [a, b] = [await goal('甲'), await goal('乙')];
      await addGoals(await done('跑步', '2026-12-01'), [a]);
      await addGoals(await done('跑步', '2026-12-02'), [a, b]);

      expect((await view()).categories[0].items[0]).toMatchObject({ count: 2, goal: null, goalCount: 0 });
    });

    it('隔着别的任务的拆出来的事也算在目标里', async () => {
      const month = await goal('减肥');
      const parent = await done('训练', '2026-12-08', { parent_id: month, status: 1 });
      await done('拉伸', '2026-12-08', { parent_id: parent });

      expect((await view()).goals).toEqual([expect.objectContaining({ goalId: month, count: 1 })]);
    });

    it('指着别人目标的带不出来', async () => {
      const theirs = await goal('别人的目标', 2, '2026-12-01', '2026-12-31', {}, await seedUser(ds!));
      await addGoals(await done('偷看', '2026-12-08'), [theirs]);
      await done('偷看上级', '2026-12-08', { parent_id: theirs });

      const body = await view();

      expect(body.goals).toEqual([]);
      expect(body.shared).toBe(0);
      expect(JSON.stringify(body)).not.toContain('别人的目标');
    });

    it('认可是加上：拆出来的任务也能认可；从它身上去掉过的目标不再猜', async () => {
      const diet = await goal('减肥');
      const other = await goal('别的', 2, '2026-11-01', '2026-11-30');
      answers = { 跑步: { category: 'health', goals: ['减肥'] } };
      const dropped = await done('跑步', '2026-12-01');
      await ds!.query('UPDATE tasks SET dropped_goal_ids = $2 WHERE id = $1', [dropped, [diet]]);
      expect((await view()).goals).toEqual([]);
      const split = await done('拆出来的', '2026-12-10', { parent_id: other });

      expect((await judge({ taskIds: [split], goalId: diet, accept: true })).status).toBe(200);

      expect(await taskRow(ds!, split)).toMatchObject({ parent_id: other, goal_ids: [diet] });
    });
  });

  describe('发给模型的输入', () => {
    it('没有去掉过的目标', async () => {
      await goal('减肥');
      answers = { 跑步: { category: 'health' } };
      await done('跑步', '2026-12-01');
      await ds!.query('UPDATE tasks SET dropped_goal_ids = $1', [['987654321']]);

      await classify();

      const sent = JSON.stringify(model.stream.mock.calls);
      expect(sent).toContain('跑步');
      expect(sent).not.toContain('987654321');
    });
  });

  describe('目标挂在更大的目标里', () => {
    it('归到月目标的事，看年时算在它挂着的年目标上', async () => {
      const year = await goal('身体变好', 1, '2026-01-01', '2026-12-31');
      const month = await goal('减重');
      await ds!.query('UPDATE tasks SET goal_ids = $2 WHERE id = $1', [month, [year]]);
      await done('跑步', '2026-12-08', { goal_id: month });

      expect((await view('2026')).goals).toEqual([expect.objectContaining({ goalId: year, count: 1 })]);
      expect((await view()).goals).toEqual([expect.objectContaining({ goalId: month, count: 1 })]);
    });
  });

  describe('改分类', () => {
    it('对同名的事都生效，之后因为新目标又归类也不改回去', async () => {
      const id = await done('游泳', '2026-12-01');
      await done('游泳', '2026-12-02');
      answers = { 游泳: { category: 'health', sub: '运动' } };
      await classify();

      const res = await relabel({ taskId: id, major: 'family', sub: ' 陪孩子 ' });

      expect([res.status, res.body]).toEqual([200, { success: true }]);
      expect((await view()).categories).toEqual([expect.objectContaining({ major: 'family', count: 2 })]);

      await goal('减肥');
      await classify();
      expect(await labels()).toEqual([{ user_id: user, major: 'family', sub: '陪孩子', by_user: true }]);
    });

    it('没归过的也能改；小类可以空', async () => {
      const id = await done('游泳');

      await relabel({ taskId: id, major: 'chores', sub: null });

      expect(await labels()).toEqual([{ user_id: user, major: 'chores', sub: null, by_user: true }]);
      expect((await view()).pending).toBe(0);
    });

    it('别人的任务、目标 404；大类不在清单、小类超过 20 字 400', async () => {
      const id = await done('游泳');
      const theirs = await done('游泳', '2026-12-01', {}, await seedUser(ds!));
      const g = await goal('减肥');

      expect((await relabel({ taskId: theirs, major: 'chores', sub: null })).status).toBe(404);
      expect((await relabel({ taskId: g, major: 'chores', sub: null })).status).toBe(404);
      expect((await relabel({ taskId: 'x', major: 'chores', sub: null })).status).toBe(400);
      expect((await relabel({ taskId: id, major: '', sub: null })).status).toBe(400);
      expect((await relabel({ taskId: id, major: 'chores', sub: '长'.repeat(21) })).status).toBe(400);
      expect((await relabel({ taskId: id, major: 'chores', sub: 3 })).status).toBe(400);
      expect(await labels()).toEqual([]);
    });
  });

  describe('长出来的大类', () => {
    const majorsOf = (body: { categories: Array<{ major: string | null; count: number }> }) => body.categories.map((g) => [g.major, g.count]);
    const rows = () => ds!.query('SELECT major, sub, grown FROM review_labels ORDER BY major, sub, title_hash');
    /** 模型把这些事归到「其他」下的这个小类，每个名字打勾 times 件 */
    async function others(sub: string, names: string[], times = 1) {
      for (const name of names) {
        answers[name] = { category: 'other', sub };
        for (let i = 0; i < times; i++) await done(name, '2026-12-10');
      }
      return classify();
    }

    it('其他下同一个小类打勾过 5 件（重复的也算）就单独成一个大类，四种视图一致', async () => {
      const first = await others('宠物', ['遛狗'], 4);
      expect(majorsOf(first.body)).toEqual([['other', 4]]);
      expect(first.body.majors).toEqual([]);

      // 第 5 件在别的月份
      await done('遛狗', '2026-11-03');
      for (const period of ['2026W50', MONTH, '2026-Q4', '2026']) {
        const body = await view(period);
        expect(body.categories.map((g: { major: string }) => g.major)).toEqual(['宠物']);
        expect(body.categories[0].items[0]).toMatchObject({ major: '宠物', sub: null });
        expect(body.majors).toEqual(['宠物']);
        expect(body.subs).toEqual({});
      }
      expect(await rows()).toEqual([{ major: '宠物', sub: null, grown: true }]);
      expect(await view()).toEqual(await view());
    });

    it('归类返回时就已经长好；之后归到它的新名字也算长出来的，再少也不缩回去', async () => {
      const res = await others('宠物', ['遛狗', '喂猫', '铲屎', '洗澡', '驱虫']);
      expect(majorsOf(res.body)).toEqual([['宠物', 5]]);

      answers['打疫苗'] = { category: '宠物' };
      answers['买猫粮'] = { category: 'other', sub: '宠物' };
      await done('打疫苗');
      await done('买猫粮');
      await classify();

      expect(inputOf(1).majors).toEqual(['宠物']);
      expect(await rows()).toEqual(Array(7).fill({ major: '宠物', sub: null, grown: true }));
      await ds!.query(`UPDATE tasks SET status = 1 WHERE title <> '遛狗'`);
      expect((await view()).majors).toEqual(['宠物']);
      // 一件都没有了就不列
      await ds!.query('UPDATE tasks SET status = 1');
      expect((await view('2026')).majors).toEqual([]);
    });

    it('最多长出 5 个，多的留在其他；用户自己写的不占名额', async () => {
      const id = await done('种花');
      await relabel({ taskId: id, major: '园艺', sub: null });
      for (const sub of ['类一', '类二', '类三', '类四', '类五', '类六']) await others(sub, [`事-${sub}`], 5);

      const body = await view();

      expect(body.majors).toHaveLength(6);
      expect(body.majors).toContain('园艺');
      expect(body.categories.at(-1)).toMatchObject({ major: 'other', count: 5 });
      expect(await ds!.query('SELECT count(DISTINCT major)::int AS n FROM review_labels WHERE grown')).toEqual([{ n: 5 }]);
    });

    it('其他下的小类不限 6 个：零碎的小类占不住名额，后来的照样能长', async () => {
      for (const n of [1, 2, 3, 4, 5, 6]) await others(`零碎${n}`, [`杂事${n}`]);

      const first = await others('宠物', ['遛狗'], 4);
      expect(first.body.subs.other).toContain('宠物');

      await done('遛狗', '2026-12-11');
      expect((await view()).majors).toEqual(['宠物']);
    });

    it('其他下的小类只给模型用得最多的 30 个', async () => {
      for (let i = 0; i < 35; i++) {
        answers[`杂事${i}`] = { category: 'other', sub: `小类${i}` };
        await done(`杂事${i}`);
      }
      await done('杂事33');
      await done('杂事34');
      await done('杂事34');
      const res = await classify();
      await done('新的事');

      await classify();

      expect(inputOf(1).subs.other).toHaveLength(30);
      expect(inputOf(1).subs.other!.slice(0, 2)).toEqual(['小类34', '小类33']);
      // 页面上的照样全给
      expect(res.body.subs.other).toHaveLength(35);
    });

    it('用户自己放进其他的不算数，也不会被挪走', async () => {
      const mine = await done('喂流浪猫');
      for (let i = 0; i < 4; i++) await done('喂流浪猫');
      await relabel({ taskId: mine, major: 'other', sub: '宠物' });
      expect((await view()).majors).toEqual([]);

      const four = await others('宠物', ['遛狗'], 4);
      expect(four.body.majors).toEqual([]);

      await done('遛狗');
      const body = await view();

      expect(majorsOf(body)).toEqual([['宠物', 5], ['other', 5]]);
      expect(await rows()).toEqual([{ major: 'other', sub: '宠物', grown: false }, { major: '宠物', sub: null, grown: true }]);
    });

    it('和自带大类同义的小类攒够了并到自带的，不占名额', async () => {
      const res = await others('运动', ['跳绳'], 5);

      expect(majorsOf(res.body)).toEqual([['health', 5]]);
      expect(res.body.majors).toEqual([]);
      expect(await rows()).toEqual([{ major: 'health', sub: null, grown: false }]);
    });

    it('排列：自带的、自定义的、其他、还没归类', async () => {
      for (const [title, major] of [['甲', 'other'], ['乙', '园艺'], ['丙', 'leisure'], ['丁', 'work']]) {
        await relabel({ taskId: await done(title), major, sub: null });
      }
      await done('没归类');

      const body = await view();

      expect(body.categories.map((g: { major: string | null }) => g.major)).toEqual(['work', 'leisure', '园艺', 'other', null]);
    });
  });

  describe('自己写的大类', () => {
    it('马上生效、之后告诉模型，模型归进去也认', async () => {
      await relabel({ taskId: await done('种花'), major: ' 园\n艺\u0000 ', sub: null });
      expect((await view()).majors).toEqual(['园 艺']);

      answers['浇水'] = { category: '园 艺', sub: '阳台' };
      answers['除草'] = { category: '庭院' };
      await done('浇水');
      await done('除草');
      const res = await classify();

      expect(inputOf(0).majors).toEqual(['园 艺']);
      expect(res.body.pending).toBe(1);
      expect(res.body.subs).toEqual({ '园 艺': ['阳台'] });
    });

    it('里面的事都挪走了就不再出现', async () => {
      const id = await done('种花');
      await relabel({ taskId: id, major: '园艺', sub: null });
      await relabel({ taskId: id, major: 'leisure', sub: null });

      expect((await view()).majors).toEqual([]);
    });

    it('和自带大类重名或同义的按自带的', async () => {
      const id = await done('定投');
      for (const [written, major] of [['投资', 'finance'], ['理财', 'finance'], ['Money', 'finance'], ['FINANCE', 'finance'], ['技能', 'growth'], ['家庭陪伴', 'family']]) {
        await relabel({ taskId: id, major: written, sub: null });
        expect((await labels())[0].major).toBe(major);
      }
    });

    it('名字最长 20 字，空的 400；和对象自带属性同名的也照常用', async () => {
      const id = await done('种花');

      expect((await relabel({ taskId: id, major: '长'.repeat(21), sub: null })).status).toBe(400);
      expect((await relabel({ taskId: id, major: ' \n ', sub: null })).status).toBe(400);
      expect((await relabel({ taskId: id, major: 3, sub: null })).status).toBe(400);
      expect((await relabel({ taskId: id, major: '长'.repeat(20), sub: null })).status).toBe(200);
      for (const name of ['constructor', '__proto__']) {
        expect((await relabel({ taskId: id, major: name, sub: '小类' })).status).toBe(200);
        const body = await view();
        expect(body.majors).toEqual([name]);
        expect(Object.entries(body.subs)).toEqual([[name, ['小类']]]);
      }
    });
  });

  it('分类按用户分开：别人同名的归类看不到、也用不着', async () => {
    const stranger = await seedUser(ds!);
    const theirs = await done('跑步', '2026-12-01', {}, stranger);
    await relabel({ taskId: theirs, major: 'mind', sub: '别人的小类' }, stranger);
    await done('跑步');

    const body = await view();

    expect([body.pending, body.subs, body.categories[0].major]).toEqual([1, {}, null]);
  });

  it('注销账号时分类结果和占位全部删除', async () => {
    await done('跑步');
    await classify();
    await ds!.query('INSERT INTO review_label_claims (user_id, claimed_at) VALUES ($1, now())', [user]);

    await new AccountPurgeService(ds!, testAnalytics(ds!)).purgeUser(user);

    expect(await labels()).toEqual([]);
    expect(await claims()).toEqual([]);
  });

  describe.each([
    ['没配', {}],
    ['写了 false', { review_categories: { enabled: false } }],
    ['写成带引号的字', { review_categories: { enabled: 'true' } }],
  ])('开关关着（%s）', (_name, feature) => {
    let off: NestExpressApplication;
    let offUrl: string;

    beforeAll(async () => {
      const moduleRef = await testingModule(feature).overrideProvider(REVIEW_CATEGORIES_CHAT_MODEL).useValue(model).compile();
      off = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
      setupApp(off);
      await off.listen(0);
      offUrl = await off.getUrl();
    });
    afterAll(async () => {
      await off?.close();
    });

    it('四个接口都回 404，登没登录都是；不调模型，什么都不改', async () => {
      const id = await done('跑步');
      const g = await goal('减肥');
      const calls = [
        ['get', `/api/review-categories?period=${MONTH}`, undefined],
        ['post', '/api/review-categories/classify', { period: MONTH }],
        ['put', '/api/review-categories/label', { taskId: id, major: 'health', sub: null }],
        ['post', '/api/review-categories/goal', { taskIds: [id], goalId: g, accept: true }],
      ] as const;

      for (const [method, path, body] of calls) {
        for (const headers of [auth(), {}]) {
          const res = await request(offUrl)[method](path).set(headers).send(body);
          expect([res.status, res.body]).toEqual([404, { statusCode: 404, error: 'Not Found', message: `Cannot ${method.toUpperCase()} ${path}` }]);
        }
      }
      // 本来就没有的地址也是 404
      expect((await request(offUrl).get('/api/no-such-thing').set(auth())).status).toBe(404);
      expect(model.stream).not.toHaveBeenCalled();
      expect(await labels()).toEqual([]);
      expect((await taskRow(ds!, id)).goal_id).toBeNull();
      expect(await balance()).toBe(50_000);
    });
  });

  it('模型不换成替身，照配置建，依赖也接得上；整个应用里登记了这个模块', { timeout: 120_000 }, async () => {
    const ref = await testingModule().compile();
    expect(ref.get(REVIEW_CATEGORIES_CHAT_MODEL, { strict: false })).toHaveProperty('stream');

    const { AppModule } = await import('../app.module');
    expect(Reflect.getMetadata('imports', AppModule)).toContain(ReviewCategoriesModule);
  });
});
