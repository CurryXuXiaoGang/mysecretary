import { describe, it, expect, afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import request, { type Response } from 'supertest';
import { createHash } from 'crypto';
import { AIMessageChunk } from '@langchain/core/messages';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AnalyticsService } from '../analytics/analytics.service';
import { RecordedAnalytics } from '../analytics/testing/analytics-stub';
import { createAppLogger } from '../app.logger';
import { setupApp } from '../app.setup';
import { CreditService } from '../billing/credit.service';
import { TasksService } from '../tasks/tasks.service';
import { seedTask, seedUser } from '../tasks/testing/task-seeds';
import { captureLogs } from '../testing/logs';
import { testGuardProvider, tokenFor } from '../testing/session';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { AccountPurgeService } from '../users/account-purge.service';
import { PURGE_ENTITIES } from '../users/testing/purge-entities';
import { REVIEW_ADVICE_CHAT_MODEL } from './advice-prompt';
import { ReviewAdviceModule } from './review-advice.module';
import { ReviewAdviceService } from './review-advice.service';
import { streamed } from './testing/model-stub';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PURGE_ENTITIES);

const MONTH = '2026-12';
const ADVICE = '早上打勾最多，跑步放到早上 7 点。\n加班多的那周，读书减到 1 次。';
const NO_CHARGE = '这次没写出来，没有扣点。稍后再试';

describe.skipIf(!ds)('/review-advice（真库、真登录守卫、真扣点、真任务服务，只有模型是替身）', () => {
  const analytics = new RecordedAnalytics();
  const model = { stream: vi.fn() };
  let app: NestExpressApplication;
  let baseUrl: string;
  let user: string;
  let postponed: string;

  // 模块照线上的接法整个导入，依赖接不上就起不来；它从别处拿的只有库、配置和使用统计
  class TestInfra {}
  const testingModule = () =>
    Test.createTestingModule({
      imports: [
        {
          module: TestInfra,
          global: true,
          providers: [
            { provide: DataSource, useValue: ds },
            { provide: ConfigService, useValue: new ConfigService({ app: { mode: 'dev_test' }, deepseek: { api_key: 'k' } }) },
            { provide: AnalyticsService, useValue: analytics.asService() },
          ],
          exports: [DataSource, ConfigService, AnalyticsService],
        },
        ReviewAdviceModule,
      ],
      providers: [testGuardProvider(ds!)],
    });

  beforeAll(async () => {
    const moduleRef = await testingModule().overrideProvider(REVIEW_ADVICE_CHAT_MODEL).useValue(model).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: createAppLogger({ LOG_FORMAT: 'json' }) });
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
  });
  afterAll(async () => {
    await app?.close();
    await destroyTestDataSource(ds);
  });

  const at = (time: string) => vi.setSystemTime(new Date(time));
  const day = (date: string, over: Record<string, unknown> = {}) => ({ period_start: date, period_end: date, ...over });
  const goal = (start: string, end: string, over: Record<string, unknown> = {}) => ({ level: 2, period_start: start, period_end: end, start_time: null, end_time: null, ...over });
  const setBalance = (milliPoints: number, id = user) =>
    ds!.query('INSERT INTO user_credits (user_id, balance) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET balance = $2', [id, milliPoints]);

  // 12 月：一件做了，一件延期 2 次没做，一个目标没做到；11 月：一件没做
  beforeEach(async () => {
    await ds!.query(`TRUNCATE ${ds!.entityMetadatas.map((m) => m.tableName).join(', ')} RESTART IDENTITY CASCADE`);
    user = await seedUser(ds!);
    await ds!.query(
      `UPDATE users SET nickname = '小明', assistant_name = '阿秘', user_prompt_habit = '晚上不安排运动', sleep_start_time = '22:30', sleep_end_time = '06:30' WHERE id = $1`,
      [user],
    );
    await setBalance(50_000);
    await seedTask(ds!, user, day('2026-12-20', { title: '写周报', status: 2 }));
    postponed = String((await seedTask(ds!, user, day('2026-12-22', { title: '跑步', start_time: '20:00', end_time: '21:00' }))).id);
    await ds!.query(`UPDATE tasks SET original_date = '2026-12-18', postpone_count = 2 WHERE id = $1`, [postponed]);
    const missed = await seedTask(ds!, user, goal('2026-12-01', '2026-12-20', { title: '每周跑步 2 次', status: 4 }));
    await ds!.query(`UPDATE tasks SET outcome_note = '加班太多' WHERE id = $1`, [missed.id]);
    await seedTask(ds!, user, day('2026-11-05', { title: '十一月的事', start_time: null, end_time: null }));
    model.stream.mockReset();
    says(ADVICE);
    analytics.events = [];
    vi.useFakeTimers({ toFake: ['Date'] });
    at('2026-12-27T04:00:00.000Z'); // 北京时间 2026-12-27 12:00
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  type Headers = Record<string, string>;
  const auth = (id = user) => ({ Authorization: `Bearer ${tokenFor(id)}` });
  const read = async (period: unknown = MONTH, headers: Headers = {}) =>
    request(baseUrl).get('/api/review-advice').query(period === null ? {} : { period }).set({ ...auth(), ...headers });
  const post = async (body: object, headers: Headers = {}) => request(baseUrl).post('/api/review-advice').set({ ...auth(), ...headers }).send(body);
  /** 页面上没有显示着的建议，点「让秘书写几句」 */
  const write = (period: unknown = MONTH, headers: Headers = {}) => post(period === null ? {} : { period }, headers);
  /** 页面上显示着现在存着的这一份，点「重写」：把它的 writtenAt 原样带回去 */
  const rewrite = async () => post({ period: MONTH, seen: (await read()).body.advice.writtenAt });

  const balance = async () => Number((await ds!.query('SELECT balance FROM user_credits WHERE user_id = $1', [user]))[0].balance);
  const ledger = () => ds!.query('SELECT reason, delta_milli_points::int AS delta, output_tokens AS tokens, balance_after::int AS left FROM credit_transactions ORDER BY created_at');
  const rows = () => ds!.query('SELECT user_id, month, body, claimed_at::text AS claimed FROM review_advices');
  const promptSent = () => (model.stream.mock.calls[0][0] as Array<{ content: string }>).map((m) => m.content);

  const reply = async (text: string) => streamed(text, 120);
  /** 从现在起，模型写的都是这一份 */
  const says = (text: string) => model.stream.mockImplementation(() => reply(text));
  /** 下一次调模型先不回，等测试放行 */
  const hold = () => {
    let finish!: (text: string) => void;
    model.stream.mockReturnValueOnce(new Promise((resolve) => { finish = (text) => resolve(reply(text)); }));
    return finish;
  };
  const modelCalled = (times: number) => vi.waitFor(() => expect(model.stream).toHaveBeenCalledTimes(times), 5_000);
  /** 查完余额、还没占位的时候做一件事 */
  const beforeClaim = (fn: () => Promise<unknown>) => {
    const credits = app.get(CreditService, { strict: false });
    const hasBalance = credits.hasBalance.bind(credits);
    vi.spyOn(credits, 'hasBalance').mockImplementationOnce(async (id) => {
      const has = await hasBalance(id);
      await fn();
      return has;
    });
  };

  /** 故意出错的都用它发：报错不刷到测试输出里，留下来查。用户的东西一个字都不能进日志 */
  const withLogs = async (send: () => Promise<Response>) => {
    const logs = captureLogs();
    const res = await send().finally(() => logs.restore());
    expect(logs.lines().join('\n')).not.toMatch(/跑步|加班|写周报|早上打勾|读书/);
    const messages = (level: string) => logs.records().filter((r) => r.level === level).map((r) => String(r.message));
    return { res, warnings: messages('warn'), errors: messages('error') };
  };
  const failedLog = (kind: string) => [`写建议失败 user=${user} month=${MONTH}：${kind}`];

  it('没写过：advice 为空，不调模型', async () => {
    const res = await read();

    expect([res.status, res.body]).toEqual([200, { advice: null }]);
    expect(model.stream).not.toHaveBeenCalled();
  });

  it('发给模型的消息里没有去掉过的目标', async () => {
    await ds!.query('UPDATE tasks SET dropped_goal_ids = $1', [['987654321']]);

    expect((await write()).status).toBe(200);

    const sent = JSON.stringify(model.stream.mock.calls);
    expect(sent).toContain('跑步');
    expect(sent).not.toContain('987654321');
  });

  it('第一次写：返回并存下来，扣点记一条流水，任务一行都没变；第二天再打开还是这一份，不再扣', async () => {
    const tasks = await ds!.query('SELECT * FROM tasks ORDER BY id');

    const res = await write();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ advice: { text: ADVICE, writtenAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/), outdated: false } });
    expect(await ledger()).toEqual([{ reason: 'consume', delta: -1000, tokens: 120, left: 49_000 }]);
    expect(analytics.list()).toEqual([['credits_charged', { millipoints: 1000, kind: 'review' }]]);
    expect(await ds!.query('SELECT * FROM tasks ORDER BY id')).toEqual(tasks);

    at('2026-12-28T04:00:00.000Z');
    expect((await read()).body).toEqual(res.body);
    expect(await balance()).toBe(49_000);
    expect(model.stream).toHaveBeenCalledTimes(1);
  });

  it('交给模型的只有这几样：没有昵称、秘书名字、习惯、任务编号和上个月的任务标题', async () => {
    await write();

    const [rules, data] = promptSent();
    expect(rules).toMatch(/用中文写。$/);
    expect(rules).not.toMatch(/小明|阿秘|晚上不安排运动/);
    expect(data).toBe(`今天：2026-12-27
睡眠时段：22:30–06:30；工作时段：09:00–18:00
复盘的月份：2026-12

这个月到今天为止：安排 2 件，打勾 1 件（50%）
- 早上（12 点前）：安排 1 件，打勾 1 件（100%）
- 晚上（18 点后）：安排 1 件，打勾 0 件（0%）
上个月：安排 1 件，打勾 0 件（0%）
- 没定时间：安排 1 件，打勾 0 件（0%）
这个月延期最多的任务：
- 「跑步」延期 2 次
这个月到期的目标：
- 月目标「每周跑步 2 次」：没做到，原因：加班太多`);
  });

  it('今天和当月按用户的时区算', async () => {
    at('2026-12-31T17:00:00.000Z'); // 北京时间已经是 2027-01-01，洛杉矶还是 2026-12-31
    await ds!.query(`UPDATE users SET timezone = 'America/Los_Angeles' WHERE id = $1`, [user]);
    await write();

    expect(promptSent()[1]).toMatch(/^今天：2026-12-31\n[^]*\n这个月到今天为止：/);
  });

  it('「之前到期」「以后到期」两组不交给模型：按季写，只有本季和上一季的数和本季到期的目标', async () => {
    const quarterly = (start: string, end: string, title: string) => seedTask(ds!, user, goal(start, end, { level: 5, title }));
    await quarterly('2026-04-01', '2026-06-30', '过期没标的季目标');
    await quarterly('2027-01-01', '2027-03-31', '以后到期的季目标');
    await quarterly('2026-10-01', '2026-12-31', '本季目标');
    await seedTask(ds!, user, day('2026-09-10', { title: '上一季的事', status: 2 }));
    await seedTask(ds!, user, day('2026-06-10', { title: '更早一季的事' }));
    const review = await app.get(TasksService, { strict: false }).getMonthlyReview(user, '2026-Q4', '2026-12-27');
    expect([review.overdueCount, review.laterCount]).toEqual([1, 1]);

    expect((await write('2026-Q4')).status).toBe(200);

    expect(promptSent()[1]).toBe(`今天：2026-12-27
睡眠时段：22:30–06:30；工作时段：09:00–18:00
复盘的季度：2026-Q4

这个季度到今天为止：安排 3 件，打勾 1 件（33%）
- 早上（12 点前）：安排 1 件，打勾 1 件（100%）
- 晚上（18 点后）：安排 1 件，打勾 0 件（0%）
- 没定时间：安排 1 件，打勾 0 件（0%）
上个季度：安排 1 件，打勾 1 件（100%）
- 早上（12 点前）：安排 1 件，打勾 1 件（100%）
这个季度延期最多的任务：
- 「跑步」延期 2 次
这个季度到期的目标：
- 季目标「本季目标」：进行中
- 月目标「每周跑步 2 次」：没做到，原因：加班太多`);
  });

  it('各周期分开存：给第四季度写的，打开 12 月、这一周、这一年都没有；编号原样存在 month 列', async () => {
    await write('2026-Q4');

    for (const other of [MONTH, '2026W52', '2026']) expect((await read(other)).body).toEqual({ advice: null });
    expect((await read('2026-Q4')).body.advice.text).toBe(ADVICE);
    expect((await rows()).map((r: { month: string }) => r.month)).toEqual(['2026-Q4']);
  });

  it.each(['2026W52', '2026W53', '2026'])('%s 也能写能读', async (period) => {
    await seedTask(ds!, user, day('2026-12-23', { status: 2 }));
    await seedTask(ds!, user, day('2026-12-28', { status: 2 }));
    at('2026-12-31T04:00:00.000Z');

    const written = await write(period);

    expect(written.status).toBe(200);
    expect((await read(period)).body).toEqual(written.body);
  });

  it.each([
    ['2026W40', '这一周还没有可以复盘的任务和目标', 'There are no tasks or goals to review this week yet'],
    ['2026-Q1', '这个季度还没有可以复盘的任务和目标', 'There are no tasks or goals to review this quarter yet'],
    ['2025', '这一年还没有可以复盘的任务和目标', 'There are no tasks or goals to review this year yet'],
  ])('%s 没有可写的：400，原因说的是这种周期', async (period, zh, en) => {
    expect((await write(period)).body.message).toBe(zh);
    expect((await write(period, { 'Accept-Language': 'en' })).body.message).toBe(en);
  });

  // 上线前算摘要的办法照抄在这里：多算一个新字段，以前的月建议就会全被标成过时
  it('以前写的月建议还在，也不因为多了新字段变成过时', async () => {
    const [{ id }] = await ds!.query(`SELECT id FROM tasks WHERE title = '每周跑步 2 次'`);
    const count = (planned: number, done: number, percent: number) => ({ planned, done, percent });
    const old = {
      ...count(2, 1, 50),
      periods: [{ period: 'morning', ...count(1, 1, 100) }, { period: 'evening', ...count(1, 0, 0) }],
      postponed: [{ id: postponed, title: '跑步', date: '2026-12-18', postponeCount: 2, done: false }],
      goals: [{ id: String(id), title: '每周跑步 2 次', level: 2, periodStart: '2026-12-01', periodEnd: '2026-12-20', outcome: 'missed', note: '加班太多' }],
      goalCounts: { total: 1, achieved: 0, unconfirmed: 0 },
    };
    const sortKeys = (_key: string, value: unknown) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
        : value;
    await ds!.query(
      `INSERT INTO review_advices (user_id, month, body, data_hash, written_at) VALUES ($1, '2026-12', '以前写的', $2, now())`,
      [user, createHash('sha256').update(JSON.stringify(old, sortKeys)).digest('hex')],
    );

    expect((await read()).body.advice).toMatchObject({ text: '以前写的', outdated: false });
  });

  it('textOf：聊天要用的只有正文，没写过、写了没成的都是空', async () => {
    const advice = app.get(ReviewAdviceService, { strict: false });
    model.stream.mockRejectedValueOnce(new Error('模型出错'));
    await withLogs(write);
    expect(await advice.textOf(user, MONTH)).toBeNull();

    await write();
    expect(await advice.textOf(user, MONTH)).toBe(ADVICE);
    expect(await advice.textOf(user, '2026-11')).toBeNull();
    expect(await advice.textOf('999', MONTH)).toBeNull();
  });

  describe('数字变了提示可以重写', () => {
    const outdated = async () => (await read()).body.advice.outdated;

    it('写完以后补了打勾：照常显示原来的，说明是按以前的数据写的；重写换成新的，再扣一次', async () => {
      await write();
      await app.get(TasksService, { strict: false }).setDailyTaskCompletion(postponed, user, true);
      expect((await read()).body.advice).toMatchObject({ text: ADVICE, outdated: true });

      says('读书也放早上。');
      expect((await rewrite()).body.advice).toMatchObject({ text: '读书也放早上。', outdated: false });
      expect((await read()).body.advice).toMatchObject({ text: '读书也放早上。', outdated: false });
      expect(await balance()).toBe(48_000);
    });

    it('目标改了结果、进行中的目标过了到期日：都算变了', async () => {
      const ongoing = await seedTask(ds!, user, goal('2026-12-01', '2026-12-31', { title: '读完 2 本书' }));
      await write();
      expect(await outdated()).toBe(false);

      at('2027-01-01T04:00:00.000Z');
      expect(await outdated()).toBe(true);

      await rewrite();
      expect(await outdated()).toBe(false);
      await ds!.query('UPDATE tasks SET status = 2 WHERE id = $1', [ongoing.id]);
      expect(await outdated()).toBe(true);
    });

    it('只改作息时间：不算变', async () => {
      await write();
      await ds!.query(`UPDATE users SET sleep_start_time = '00:30', work_end_time = '20:00' WHERE id = $1`, [user]);
      expect(await outdated()).toBe(false);
    });

    it('代码里字段换个先后，数没变：不算变', async () => {
      await write();
      const reversed = (v: unknown): unknown => {
        if (Array.isArray(v)) return v.map(reversed);
        return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reversed(x)])) : v;
      };
      const tasks = app.get(TasksService, { strict: false });
      const getMonthlyReview = tasks.getMonthlyReview.bind(tasks);
      vi.spyOn(tasks, 'getMonthlyReview').mockImplementation(async (...args) => reversed(await getMonthlyReview(...args)) as never);
      expect(await outdated()).toBe(false);
    });
  });

  describe('写好了、用户还没看到的那一份：直接给，不重写也不再扣点', () => {
    it('没等写完就离开，回来又点一次（页面上没有显示着的，没带 seen）', async () => {
      const first = await write();
      says('不该写的第二份');
      const again = await write();

      expect([again.status, again.body]).toEqual([200, first.body]);
      expect(model.stream).toHaveBeenCalledTimes(1);
      expect(await ledger()).toHaveLength(1);
    });

    it('页面上还是上一份（换了手机、断了网）：给新的那份', async () => {
      const old = (await write()).body.advice;
      says('新写的');
      const latest = await rewrite();
      says('不该写的第三份');

      expect((await post({ period: MONTH, seen: old.writtenAt })).body).toEqual(latest.body);
      expect(model.stream).toHaveBeenCalledTimes(2);
      expect(await ledger()).toHaveLength(2);
    });

    // 库里到微秒，给页面的只到毫秒：直接拿库里的比，同一份永远算「更晚」，就永远重写不了
    it('看过现在这一份，把它的 writtenAt 原样带回来：真的重写，扣第二次', async () => {
      await write();
      await ds!.query(`UPDATE review_advices SET written_at = date_trunc('milliseconds', written_at) + interval '999 microseconds'`);
      const shown = (await read()).body.advice.writtenAt;
      says('新写的');

      expect((await post({ period: MONTH, seen: shown })).body.advice).toMatchObject({ text: '新写的', outdated: false });
      expect(await ledger()).toHaveLength(2);
    });

    it.each([['刚才'], [''], ['9999'], ['2026-13-45T00:00:00Z'], [4_102_444_800_000], [null], [{ a: 1 }], [['2099-01-01T00:00:00Z']]])(
      'seen 是 %j，不是有效的时间：当作没带，不写不扣',
      async (seen) => {
        const first = await write();
        const again = await post({ period: MONTH, seen });

        expect([again.status, again.body]).toEqual([200, first.body]);
        expect(await ledger()).toHaveLength(1);
      },
    );

    it('余额是 0 也给；真要重写才要点数', async () => {
      const first = await write();
      await setBalance(0);

      expect((await write()).body).toEqual(first.body);
      expect((await rewrite()).status).toBe(402);
    });

    it('写好以后数字变了：给的时候也说明', async () => {
      await write();
      await app.get(TasksService, { strict: false }).setDailyTaskCompletion(postponed, user, true);

      expect((await write()).body.advice).toMatchObject({ text: ADVICE, outdated: true });
    });

    it('别处正在重写：没看过的那份照样马上给，不用等', async () => {
      const first = await write();
      const finish = hold();
      const rewriting = rewrite();
      await modelCalled(2);

      expect((await write()).body).toEqual(first.body);

      finish('新写的');
      expect((await rewriting).status).toBe(200);
    });

    it('两下点得很近，第一次刚写完、第二次才占上：给第一次写的，占位清掉', async () => {
      const finish = hold();
      const first = write();
      await modelCalled(1);
      // 第二次已经查过「没有没看过的」，占位之前等第一次写完
      const arrived = new Promise<void>((resolve) => beforeClaim(async () => { resolve(); await first; }));
      const second = write();
      await arrived;
      finish(ADVICE);

      expect((await second).body).toEqual((await first).body);
      expect(model.stream).toHaveBeenCalledTimes(1);
      expect(await ledger()).toHaveLength(1);
      expect(await rows()).toEqual([{ user_id: user, month: MONTH, body: ADVICE, claimed: null }]);
    });
  });

  it('没有计入的任务、也没有目标的月份：400，不调模型、不扣点；只有目标的月份能写', async () => {
    await seedTask(ds!, user, day('2026-10-08', { status: 3 })); // 取消了的不计入
    const empty = await write('2026-10');
    expect([empty.status, empty.body]).toEqual([400, { message: '这个月还没有可以复盘的任务和目标' }]);
    expect(model.stream).not.toHaveBeenCalled();
    expect(await rows()).toEqual([]);

    await seedTask(ds!, user, goal('2026-10-01', '2026-10-31', { title: '学游泳' }));
    expect((await write('2026-10')).status).toBe(200);
    expect(promptSent()[1]).toMatch(/\n这个月：没有\n上个月：没有\n这个月延期最多的任务：没有\n这个月到期的目标：\n- 月目标「学游泳」：到期了，还没说结果$/);
  });

  describe('点数', () => {
    const noCredits = { message: '点数不足，充值后再让秘书写', code: 'INSUFFICIENT_CREDITS' };

    it('余额是 0：402，不调模型、不占位', async () => {
      await setBalance(0);
      const res = await write();

      expect([res.status, res.body]).toEqual([402, noCredits]);
      expect(model.stream).not.toHaveBeenCalled();
      expect(await rows()).toEqual([]);
    });

    it('余额不到 1 点，写完才知道不够：402，不保存，原来那份还在；充值后马上能写', async () => {
      await write();
      await setBalance(500);
      says('新写的');
      const res = await rewrite();

      expect([res.status, res.body]).toEqual([402, noCredits]);
      expect(await balance()).toBe(500);
      expect((await read()).body.advice.text).toBe(ADVICE);

      await setBalance(50_000);
      expect((await rewrite()).body.advice.text).toBe('新写的');
    });
  });

  describe('没写出来', () => {
    it.each([
      ['模型出错', () => Promise.reject(new Error('服务忙')), 'Error'],
      ['超时', () => Promise.reject(new DOMException('aborted due to timeout', 'TimeoutError')), 'TimeoutError 23'],
      ['写出来是空的', () => reply(' \n '), 'EmptyAdviceError'],
      ['只有开场白', () => reply('看了你的数据，有这几条建议：'), 'EmptyAdviceError'],
      ['写到长度上限，只有半份', async () => streamed('早上打勾最多，跑', 120, 'length'), 'UnfinishedAdviceError length'],
      ['模型服务中途收了尾，没说原因', async () => streamed('早上打勾最多，跑', 120, null), 'UnfinishedAdviceError'],
    ])('%s：502，说明没有扣点，余额不变，以前那份还在，马上再写能成功', async (_name, answer, kind) => {
      await write();
      model.stream.mockImplementationOnce(answer);

      const { res, warnings } = await withLogs(rewrite);

      expect([res.status, res.body]).toEqual([502, { message: NO_CHARGE }]);
      expect(warnings).toEqual(failedLog(kind));
      expect(await balance()).toBe(49_000);
      expect((await read()).body.advice.text).toBe(ADVICE);

      says('新写的');
      expect((await rewrite()).body.advice.text).toBe('新写的');
    });

    it('写到一半超时，模型的流悄悄结束：502，不扣点，也不把半份存下来', async () => {
      const clock = new AbortController();
      vi.spyOn(AbortSignal, 'timeout').mockReturnValue(clock.signal);
      model.stream.mockImplementationOnce(async () => (async function* () {
        yield new AIMessageChunk({ content: '早上打勾最多，' });
        clock.abort(new DOMException('aborted due to timeout', 'TimeoutError'));
      })());

      const { res, warnings } = await withLogs(write);

      expect([res.status, res.body]).toEqual([502, { message: NO_CHARGE }]);
      expect(warnings).toEqual(failedLog('TimeoutError 23'));
      expect(await ledger()).toEqual([]);
      expect(await rows()).toEqual([{ user_id: user, month: MONTH, body: null, claimed: null }]);
    });

    class APIConnectionError extends Error {}
    it.each([
      ['模型的报错里夹着标题和写了一半的建议', Object.assign(new SyntaxError('Unexpected token: "「跑步」早上打勾最多"'), { status: 503 }), 'SyntaxError 503'],
      ['报错只有类名、没有别的线索', new APIConnectionError('跑步'), 'APIConnectionError'],
    ])('%s：日志里只写种类和状态码，不写原话', async (_name, err, kind) => {
      model.stream.mockRejectedValueOnce(err);
      expect((await withLogs(write)).warnings).toEqual(failedLog(kind));
    });
  });

  describe('同一个月同时写', () => {
    it('连点两下：第二次 409，只调一次模型、只扣一次点', async () => {
      const finish = hold();
      const both = [write(), write()];

      const loser = await Promise.race(both);
      expect([loser.status, loser.body]).toEqual([409, { message: '上一份还在写，过一会儿再来看' }]);
      finish(ADVICE);

      expect((await Promise.all(both)).map((res) => res.status).sort()).toEqual([200, 409]);
      expect(model.stream).toHaveBeenCalledTimes(1);
      expect(await ledger()).toHaveLength(1);
    });

    it('手机中途断了网：服务端照样写完、扣点、存下来，再取就是这一份', async () => {
      const finish = hold();
      const lost = request(baseUrl).post('/api/review-advice').set(auth()).send({ period: MONTH });
      const gone = lost.then(() => '收到了', () => '断了');
      await modelCalled(1);
      lost.abort();
      finish(ADVICE);

      expect(await gone).toBe('断了');
      await vi.waitFor(async () => expect((await read()).body.advice?.text).toBe(ADVICE), 5_000);
      expect(await ledger()).toHaveLength(1);
    });

    it('正在重写时打开：还看得到原来那份；再点重写：409', async () => {
      await write();
      const finish = hold();
      const rewriting = rewrite();
      await modelCalled(2);

      expect((await read()).body.advice.text).toBe(ADVICE);
      expect((await rewrite()).status).toBe(409);

      finish('新写的');
      expect((await rewriting).status).toBe(200);
    });

    it('占位不到 2 分钟的占不上，超过 2 分钟的（进程中途没了）能重新占', async () => {
      await ds!.query(`INSERT INTO review_advices (user_id, month, claimed_at) VALUES ($1, $2, now() - interval '90 seconds')`, [user, MONTH]);
      expect((await write()).status).toBe(409);

      await ds!.query(`UPDATE review_advices SET claimed_at = now() - interval '121 seconds'`);
      expect((await write()).status).toBe(200);
    });

    it('第一次拖过 2 分钟、第二次已经接着写：第一次不扣点，也不清掉第二次的占位', async () => {
      const finishFirst = hold();
      const first = write();
      await modelCalled(1);
      await ds!.query(`UPDATE review_advices SET claimed_at = claimed_at - interval '3 minutes'`);
      const finishSecond = hold();
      const second = write();
      await modelCalled(2);

      const { res, warnings } = await withLogs(() => { finishFirst('第一次写的'); return first; });
      expect([res.status, res.body]).toEqual([502, { message: NO_CHARGE }]);
      expect(warnings).toEqual([`写完时占位已经不在了，没扣点 user=${user} month=${MONTH}`]);
      expect(await ledger()).toEqual([]);
      expect((await write()).status).toBe(409);

      finishSecond('第二次写的');
      expect((await second).body.advice.text).toBe('第二次写的');
      expect((await read()).body.advice.text).toBe('第二次写的');
      expect(await ledger()).toHaveLength(1);
    });
  });

  describe('占上位以后出了别的错', () => {
    it.each([
      ['取上个月', () => {
        const tasks = app.get(TasksService, { strict: false });
        const getMonthlyReview = tasks.getMonthlyReview.bind(tasks);
        vi.spyOn(tasks, 'getMonthlyReview').mockImplementation(async (userId, month, today) => {
          if (month === '2026-11') throw new Error('连不上库');
          return getMonthlyReview(userId, month, today);
        });
      }],
      ['扣点', () => { vi.spyOn(app.get(CreditService, { strict: false }), 'consume').mockRejectedValue(new Error('连不上库')); }],
    ])('%s出错：不扣点、不保存，占位清掉，马上再写能成功', async (_name, breakIt) => {
      breakIt();
      const { res, errors } = await withLogs(write);
      expect(res.status).toBe(500);
      expect(errors).toEqual([expect.stringMatching(/^Error: 连不上库/)]);
      expect(await ledger()).toEqual([]);
      expect(await rows()).toEqual([{ user_id: user, month: MONTH, body: null, claimed: null }]);

      vi.restoreAllMocks();
      expect((await write()).status).toBe(200);
    });

    it('没写成、清占位也出错：返回的还是原来的原因', async () => {
      model.stream.mockImplementationOnce(async () => {
        await ds!.query('ALTER TABLE review_advices RENAME TO review_advices_away');
        throw new Error('服务忙');
      });
      try {
        const { res, warnings } = await withLogs(write);
        expect([res.status, res.body]).toEqual([502, { message: NO_CHARGE }]);
        expect(warnings).toEqual([...failedLog('Error'), `清占位失败 user=${user} month=${MONTH}：QueryFailedError 42P01`]);
      } finally {
        await ds!.query('ALTER TABLE review_advices_away RENAME TO review_advices');
      }
    });
  });

  describe('写的时候账号注销了：建议不会又冒出来，不扣点', () => {
    const purge = () => new AccountPurgeService(ds!, analytics.asService()).purgeUser(user);
    const nothingLeft = async () => {
      expect(await rows()).toEqual([]);
      expect(await ledger()).toEqual([]);
    };

    it('正在等模型写', async () => {
      model.stream.mockImplementationOnce(async () => {
        await purge();
        return reply(ADVICE);
      });

      const { res, warnings } = await withLogs(write);
      expect([res.status, res.body]).toEqual([502, { message: NO_CHARGE }]);
      expect(warnings).toEqual([`写完时占位已经不在了，没扣点 user=${user} month=${MONTH}`]);
      await nothingLeft();
    });

    it('查完余额、还没占位', async () => {
      beforeClaim(purge);

      expect((await write()).status).toBe(409);
      expect(model.stream).not.toHaveBeenCalled();
      await nothingLeft();
    });

    it('注销做到一半、还没提交时来占位：等它提交，占不上', async () => {
      const purging = ds!.createQueryRunner();
      try {
        await purging.startTransaction();
        await purging.query('UPDATE users SET status = 2 WHERE id = $1', [user]);
        await purging.query('DELETE FROM review_advices WHERE user_id = $1', [user]);
        const writing = write();
        const waiting = () => ds!.query(`SELECT pid FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`);
        await vi.waitFor(async () => expect(await waiting()).toHaveLength(1), 5_000);
        await purging.commitTransaction();

        expect((await writing).status).toBe(409);
      } finally {
        await purging.release();
      }
      expect(model.stream).not.toHaveBeenCalled();
      await nothingLeft();
    });
  });

  describe('扣了点却没存上', () => {
    afterEach(() => ds!.query('ALTER TABLE review_advices DROP CONSTRAINT IF EXISTS no_body'));

    /** 真的扣完点、还没存的时候做一件事 */
    const afterCharge = (sql: string) => {
      const credits = app.get(CreditService, { strict: false });
      const consume = credits.consume.bind(credits);
      vi.spyOn(credits, 'consume').mockImplementationOnce(async (...args) => {
        await consume(...args);
        await ds!.query(sql);
      });
    };

    it.each([
      ['那一行没了（账号刚被清掉）', 'DELETE FROM review_advices', '占位已经不在了', []],
      ['占位被下一次拿走', `UPDATE review_advices SET claimed_at = '2026-12-27T04:00:00Z'`, '占位已经不在了', [{ body: null, claimed: expect.stringMatching(/^2026-12-27/) }]],
      ['写库出错', 'ALTER TABLE review_advices ADD CONSTRAINT no_body CHECK (body IS NULL)', 'QueryFailedError 23514', [{ body: null, claimed: null }]],
    ])('%s：照样把写好的给用户，不说没有扣点；记一条错误日志，带编号、不带内容', async (_name, sql, reason, left) => {
      afterCharge(sql);
      const { res, errors } = await withLogs(write);

      expect(res.status).toBe(200);
      expect(res.body.advice).toEqual({ text: ADVICE, writtenAt: '2026-12-27T04:00:00.000Z', outdated: false });
      expect(await balance()).toBe(49_000);
      expect((await rows()).map(({ body, claimed }: { body: string; claimed: string }) => ({ body, claimed }))).toEqual(left);
      expect(errors).toEqual([`扣了点，建议没存上 user=${user} month=${MONTH}：${reason}`]);
    });
  });

  it.each([['2026-13'], ['2026-1'], ['abc'], [''], [null], [202612], [['2026-12', '2026-11']], ['2026W54'], ['2026-Q5']])('时间段是 %j：读和写都是 400，原因用用户的语言', async (month) => {
    const en = { 'Accept-Language': 'en' };
    for (const send of [read, write]) {
      const [zhRes, enRes] = [await send(month), await send(month, en)];
      expect([zhRes.status, zhRes.body.message]).toEqual([400, '时间段写错了']);
      expect([enRes.status, enRes.body.message]).toEqual([400, 'Invalid time period.']);
    }
    expect(model.stream).not.toHaveBeenCalled();
  });

  it.each(['null', '[]', '[{"period":"2026-12"}]', '"2026-12"', '{"period":null}', '{"period":{"a":1}}', '{"month":"2026-12"}', '{', ''])('正文是 %j：400，不报 500', async (body) => {
    const res = await request(baseUrl).post('/api/review-advice').set({ ...auth(), 'Content-Type': 'application/json' }).send(body);

    expect(res.status).toBe(400);
    expect(model.stream).not.toHaveBeenCalled();
  });

  it('只看得到自己的：同一个月各写各的', async () => {
    const other = await seedUser(ds!);
    await seedTask(ds!, other, day('2026-12-20', { status: 2 }));
    await setBalance(50_000, other);
    await write();
    expect((await read(MONTH, auth(other))).body).toEqual({ advice: null });

    says('别人的');
    expect((await write(MONTH, auth(other))).body.advice.text).toBe('别人的');
    expect((await read()).body.advice.text).toBe(ADVICE);
    expect((await read(MONTH, auth(other))).body.advice.text).toBe('别人的');
  });

  it('界面是英文：按英文写，每一种原因也是英文；没带语言时用资料里的', async () => {
    const messageOf = async (month = MONTH) => {
      const { res } = await withLogs(() => write(month, { 'Accept-Language': 'en' }));
      return [res.status, res.body.message];
    };
    expect(await messageOf('2026-10')).toEqual([400, 'There are no tasks or goals to review this month yet']);
    model.stream.mockRejectedValueOnce(new Error('busy'));
    expect(await messageOf()).toEqual([502, "It couldn't be written this time and nothing was charged. Try again later"]);
    await ds!.query('UPDATE review_advices SET claimed_at = now()');
    expect(await messageOf()).toEqual([409, 'The last one is still being written. Check back in a moment']);
    await setBalance(0);
    expect(await messageOf()).toEqual([402, 'Not enough points. Top up to get advice']);

    await setBalance(50_000);
    await ds!.query('UPDATE review_advices SET claimed_at = NULL');
    await ds!.query(`UPDATE users SET language = 'en' WHERE id = $1`, [user]);
    model.stream.mockClear();
    expect((await write()).status).toBe(200);
    const [rules, data] = promptSent();
    expect(rules).toMatch(/Write in English\.$/);
    expect(data).toMatch(/^Today: 2026-12-27\n[^]*\nThis month so far: /);
  });

  it('没登录：读和写都是 401', async () => {
    expect((await request(baseUrl).get('/api/review-advice').query({ period: MONTH })).status).toBe(401);
    expect((await request(baseUrl).post('/api/review-advice').send({ period: MONTH })).status).toBe(401);
  });

  it('模型不换成替身，照配置建，依赖也接得上；整个应用里登记了这个模块', async () => {
    const ref = await testingModule().compile();
    expect(ref.get(ReviewAdviceService, { strict: false })).toBeInstanceOf(ReviewAdviceService);
    expect(ref.get(REVIEW_ADVICE_CHAT_MODEL, { strict: false })).toHaveProperty('stream');

    const { AppModule } = await import('../app.module');
    expect(Reflect.getMetadata('imports', AppModule)).toContain(ReviewAdviceModule);
  });
});
