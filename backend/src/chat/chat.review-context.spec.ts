import { describe, it, expect, afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { AIMessageChunk } from '@langchain/core/messages';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AnalyticsService } from '../analytics/analytics.service';
import { testAnalytics } from '../analytics/testing/analytics-stub';
import { SessionModule } from '../session/session.module';
import { TasksService } from '../tasks/tasks.service';
import { seedTask, seedUser, taskRow } from '../tasks/testing/task-seeds';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { PURGE_ENTITIES } from '../users/testing/purge-entities';
import type { ChatContextRequest } from './chat-context';
import { ChatModule } from './chat.module';
import { ChatService } from './chat.service';
import { LlmService } from './llm.service';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PURGE_ENTITIES);
afterAll(async () => { await destroyTestDataSource(ds); });

const REVIEW: ChatContextRequest = { type: 'review', period: '2026-12' };
const CHAT_PAGE = null;
const HEADER = '═══ 用户此刻正在看 ═══';
const ADVICE = '跑步改到周末早上，每周 1 次。\n读书放到睡前半小时。';

// ChatModule 照线上的接法整个建起来：建议是可有可无的依赖，漏了导入不会报错，只会悄悄没有建议
describe.skipIf(!ds)('在复盘页跟秘书说（真库、真模块，只有模型是替身）', () => {
  class TestInfra {}
  let moduleRef: TestingModule;
  let chat: ChatService;
  let me: string;
  /** 这一次调模型时收到的系统提示词 */
  let prompt: string;
  let script: Array<() => AIMessageChunk>;

  const reply = (content: string) => () => new AIMessageChunk({ content });
  const callTools = (calls: () => Array<[name: string, args: Record<string, unknown>]>) => () =>
    new AIMessageChunk({ content: '', tool_calls: calls().map(([name, args], i) => ({ name, args, id: `call-${i}`, type: 'tool_call' as const })) });
  // 模型只能从提示词里知道编号，和真的一样
  const idOf = (title: string) => prompt.match(new RegExp(`\\[编号 (\\d+)\\] .目标「${title}」`))![1];

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        {
          module: TestInfra,
          global: true,
          providers: [
            { provide: DataSource, useValue: ds },
            // 不设排期时段，免得按用户时区算到凌晨时聊天被挡
            { provide: ConfigService, useValue: new ConfigService({ app: { mode: 'dev_test' }, deepseek: { api_key: 'k' }, batch_compute: { window_start_hour: 0, window_end_hour: 0 } }) },
            { provide: AnalyticsService, useValue: testAnalytics() },
          ],
          exports: [DataSource, ConfigService, AnalyticsService],
        },
        SessionModule,
        ChatModule,
      ],
    }).compile();
    chat = moduleRef.get(ChatService);
    (moduleRef.get(LlmService) as unknown as { llm: unknown }).llm = {
      bindTools: () => ({
        invoke: async ([system]: Array<{ content: unknown }>) => {
          prompt = String(system.content);
          const next = script.shift();
          if (!next) throw new Error('剧本用完了，模型被多调用了一次');
          return next();
        },
      }),
    };
  });
  afterAll(async () => { await moduleRef?.close(); });

  const at = (time: string) => vi.setSystemTime(new Date(time));
  const newUser = async (timezone = 'Asia/Shanghai') => {
    const id = await seedUser(ds!);
    await ds!.query('UPDATE users SET timezone = $2 WHERE id = $1', [id, timezone]);
    await ds!.query('INSERT INTO user_credits (user_id, balance) VALUES ($1, 50000)', [id]);
    return id;
  };
  const addGoal = async (title: string, over: Record<string, unknown> = {}, note: string | null = null, user = me) => {
    const { id } = await seedTask(ds!, user, { level: 2, title, period_start: '2026-12-01', period_end: '2026-12-20', start_time: null, end_time: null, ...over });
    if (note) await ds!.query('UPDATE tasks SET outcome_note = $2 WHERE id = $1', [id, note]);
    return String(id);
  };
  const addAdvice = (body: string, month = '2026-12', user = me) =>
    ds!.query('INSERT INTO review_advices (user_id, month, body, written_at) VALUES ($1, $2, $3, now())', [user, month, body]);

  beforeEach(async () => {
    await ds!.query(`TRUNCATE ${ds!.entityMetadatas.map((m) => m.tableName).join(', ')} RESTART IDENTITY CASCADE`);
    me = await newUser();
    script = [reply('好')];
    vi.useFakeTimers({ toFake: ['Date'] });
    at('2026-12-27T04:00:00.000Z'); // 北京时间 2026-12-27 12:00
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const say = async (content: string, context: ChatContextRequest | null = REVIEW, user = me) => {
    let text = '';
    for await (const raw of chat.handleMessage(await ds!.getRepository(User).findOneByOrFail({ id: user }), content, 1, context ?? undefined)) {
      const frame = JSON.parse(raw.slice('data: '.length));
      if (frame.type === 'text') text += frame.content;
    }
    return text;
  };
  const section = () => prompt.slice(prompt.indexOf(HEADER), prompt.indexOf('═══ 处理任务的规则'));
  const goalLines = () => section().split('\n').filter((line) => line.startsWith('- ['));

  it('这个月到期的目标、结果、原因和存着的建议都告诉模型；别的月份的、别人的一个字都没有', async () => {
    const running = await addGoal('每周跑步 2 次', { status: 4 }, '加班太多');
    const reading = await addGoal('读完 2 本书', { status: 2, period_end: '2026-12-25' });
    await addAdvice(ADVICE);
    await addGoal('十一月的目标', { period_start: '2026-11-01', period_end: '2026-11-30' });
    await addAdvice('十一月的建议', '2026-11');
    const other = await newUser();
    await addGoal('别人的目标', { status: 4 }, '别人的原因', other);
    await addAdvice('别人的建议', '2026-12', other);

    await say('这个月怎么样');

    expect(goalLines()).toEqual([
      `- [编号 ${running}] 月目标「每周跑步 2 次」，2026-12-01 至 2026-12-20，没做到，原因：加班太多`,
      `- [编号 ${reading}] 月目标「读完 2 本书」，2026-12-01 至 2026-12-25，达成了`,
    ]);
    expect(section()).toContain(ADVICE);
    expect(prompt).not.toMatch(/十一月|别人/);
  });

  // 隐私政策：复盘页聊天只带这一期到期的目标，「之前到期」「以后到期」两组不发
  it('之前到期还没确认的、以后到期的目标不告诉模型', async () => {
    await addGoal('本月目标');
    await addGoal('过期没标的目标', { period_start: '2026-10-01', period_end: '2026-10-31' });
    await addGoal('以后到期的目标', { period_start: '2027-02-01', period_end: '2027-02-28' });
    const { overdueCount, laterCount } = await moduleRef.get(TasksService, { strict: false }).getMonthlyReview(me, '2026-12', '2026-12-27');
    expect([overdueCount, laterCount]).toEqual([1, 1]);

    await say('这个月怎么样');

    expect(goalLines()).toHaveLength(1);
    expect(prompt).not.toMatch(/过期没标的目标|以后到期的目标/);
  });

  it('到期没有，按用户时区的今天算：同一刻，上海已经过了 20 号，洛杉矶还没过', async () => {
    at('2026-12-20T16:30:00.000Z');
    const inLosAngeles = await newUser('America/Los_Angeles');
    await addGoal('每周跑步 2 次');
    await addGoal('每周跑步 2 次', {}, null, inLosAngeles);

    await say('跑步怎么样了');
    expect(goalLines()).toEqual([expect.stringMatching(/到期了，还没说结果$/)]);

    script = [reply('好')];
    await say('跑步怎么样了', REVIEW, inLosAngeles);
    expect(goalLines()).toEqual([expect.stringMatching(/进行中$/)]);
  });

  it('没有目标、也没写过建议：写明没有，照样能聊', async () => {
    script = [reply('这个月还没定目标，要定一个吗？')];

    expect(await say('这个月怎么样')).toBe('这个月还没定目标，要定一个吗？');

    expect(section()).toContain('这个月没有到期的目标。');
    expect(section()).not.toContain('写过的建议');
  });

  it('到期的目标超过 20 个：列前 20 个，写明还有几个', async () => {
    for (let i = 1; i <= 22; i++) await addGoal(`目标${i}`);

    await say('这个月怎么样');

    expect(goalLines()).toHaveLength(20);
    expect(section()).toContain('还有 2 个没有列出');
  });

  it('Scenario 在复盘页说结果；Scenario 空口说记下了：第一次没改就说记下了，用户看不到；改了库再回', async () => {
    const logged: unknown[] = [];
    for (const level of ['log', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => { logged.push(...args); });
    }
    const running = await addGoal('每周跑步 2 次');
    await addAdvice(ADVICE);
    script = [
      reply('记下了，跑步没做到'),
      callTools(() => [['update_task', { task_id: idOf('每周跑步 2 次'), status: 4, outcome_note: '加班太多' }]]),
      reply('记下了'),
    ];

    const text = await say('跑步没做到，加班太多');

    expect(await taskRow(ds!, running)).toMatchObject({ status: 4, outcome_note: '加班太多' });
    expect(text).toBe('记下了\n· 每周跑步 2 次 · 12月1日-12月20日');
    // 聊天记录里只有用户说的话和真正的回复，没有目标清单和建议
    expect((await chat.getHistory(me, '', 20)).map((m) => [m.role, m.content])).toEqual([[1, '跑步没做到，加班太多'], [2, text]]);
    expect(logged).toEqual(['模型没有调用工具就声称已办好，已要求它重做']);
  });

  it('Scenario 重做以后还空口说：用户看到库里现在记着的结果，聊天记录里存的也是这一句', async () => {
    await addGoal('每周跑步 2 次', { status: 4 }, '加班太多');
    const reading = await addGoal('读完 2 本书', { period_end: '2026-12-31' });
    script = [reply('记下了'), reply('读书没做到，记下了')];

    const text = await say('读书也没做到');

    expect(text).toBe('这次没有改动任务。12 月的目标现在记着的结果：「每周跑步 2 次」没做到（加班太多）。要记别的，再跟我说一声。');
    expect((await chat.getHistory(me, '', 20)).map((m) => [m.role, m.content])).toEqual([[1, '读书也没做到'], [2, text]]);
    expect(await taskRow(ds!, reading)).toMatchObject({ status: 1, outcome_note: null });
  });

  it('Scenario 一次说几个：两个目标各自记下，撤销一次一起还原', async () => {
    const running = await addGoal('每周跑步 2 次');
    const reading = await addGoal('读完 2 本书');
    script = [
      callTools(() => [
        ['update_task', { task_id: idOf('读完 2 本书'), status: 2 }],
        ['update_task', { task_id: idOf('每周跑步 2 次'), status: 4 }],
      ]),
      reply('记下了'),
    ];

    await say('读书达成了，跑步没做到');
    expect([(await taskRow(ds!, reading)).status, (await taskRow(ds!, running)).status]).toEqual([2, 4]);

    await moduleRef.get(TasksService, { strict: false }).undoLastChange(me);
    expect([(await taskRow(ds!, reading)).status, (await taskRow(ds!, running)).status]).toEqual([1, 1]);
  });

  it('只用在这一轮：下一句从聊天页发，提示词里没有这个月的目标和建议', async () => {
    await addGoal('每周跑步 2 次');
    await addAdvice(ADVICE);
    script = [reply('好'), reply('在')];

    await say('这个月怎么样');
    expect(prompt).toContain(HEADER);

    await say('在吗', CHAT_PAGE);
    expect(prompt).not.toMatch(/用户此刻正在看|每周跑步|周末早上/);
  });
});
