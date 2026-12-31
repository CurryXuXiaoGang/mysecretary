import { once } from 'events';
import { request as openRequest, type ClientRequest, type Server, type ServerResponse } from 'http';
import { inspect } from 'util';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { ChatOpenAI } from '@langchain/openai';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { RecordedAnalytics } from '../../analytics/testing/analytics-stub';
import { CreditService } from '../../billing/credit.service';
import { CreditTransaction } from '../../billing/entities/credit-transaction.entity';
import { UserCredits } from '../../billing/entities/user-credits.entity';
import { createChatModel } from '../../chat/chat-model.factory';
import { startFakeLlmServer, type FakeLlmServer } from '../../chat/testing/fake-llm-server';
import { streamed } from '../../review-advice/testing/model-stub';
import { collectLogs } from '../../testing/logs';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { createPluginsApp, PLUGINS_ENTITIES, resetPluginsDb } from '../testing/plugins-http-fixture';
import { PUSHUPS } from '../testing/pushups';
import { PLAN_DRAFT_RULES } from './plan-draft';
import type { RecipeModel } from './recipe-model';

vi.setConfig({ testTimeout: 30_000 });

const ds = await createTestDataSource([...PLUGINS_ENTITIES, UserCredits, CreditTransaction]);

const WISH = '12 周练好俯卧撑。现在一次只能做 5 个，每周能练 3 次，每次 20 分钟。膝盖有旧伤';
/** 模型写好的三段，也是接口该回的 */
const PLAN = { name: PUSHUPS.name, ...PUSHUPS.plan! };
/** 用户写的、模型写回来的，日志和使用统计里一个都不能有 */
const PRIVATE = /膝盖有旧伤|俯卧撑|打基础/;
const NOT_DRAFTED = { message: '这次没起草出来，没有扣点。可以再试一次，或者自己写' };
const NO_CREDITS = { message: '点数不够，充值后才能让 AI 写', code: 'INSUFFICIENT_CREDITS' };

describe.skipIf(!ds)('POST /api/plugins/mine/plan-draft（真库、真登录守卫、真扣点）', () => {
  const stream = vi.fn();
  const analytics = new RecordedAnalytics();
  /** 登录守卫之后、控制器之前 */
  const gate = vi.fn(async () => true);
  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let user: string;
  let other: string;

  beforeAll(async () => {
    [user, other] = await resetPluginsDb(ds!);
    const credits = new CreditService(ds!.getRepository(UserCredits), ds!.getRepository(CreditTransaction), ds!, analytics.asService());
    ctx = await createPluginsApp(ds!, [], [{ provide: APP_GUARD, useValue: { canActivate: gate } }], {
      allowedUserIds: [user], model: { stream } as unknown as RecipeModel, credits, analytics: analytics.asService(),
    });
  });
  afterAll(async () => {
    await ctx?.app.close();
    await destroyTestDataSource(ds);
  });

  let printed: ReturnType<typeof collectLogs>;
  /** 后端自己记的几行 */
  const logged = () => printed.filter(([where]) => !/^(console|std)/.test(where));
  const failedLog = (kind: string) => [['warn', `起草计划没成功 user=${user}：${kind}`]];

  const setBalance = (milliPoints: number) =>
    ds!.query('INSERT INTO user_credits (user_id, balance) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET balance = $2', [user, milliPoints]);
  const balance = async () => Number((await ds!.query('SELECT balance FROM user_credits WHERE user_id = $1', [user]))[0].balance);
  const ledger = () => ds!.query('SELECT reason, delta_milli_points::int AS delta, output_tokens AS tokens FROM credit_transactions ORDER BY created_at');
  const expectNotCharged = async () => {
    expect(await balance()).toBe(50_000);
    expect(await ledger()).toEqual([]);
    expect(analytics.list()).toEqual([]);
  };

  beforeEach(async () => {
    await ds!.query('TRUNCATE user_credits, credit_transactions, user_plugins, tasks CASCADE');
    await ds!.query(`UPDATE users SET nickname = '小明', assistant_name = '阿秘', user_prompt_habit = '晚上不安排运动'`);
    await setBalance(50_000);
    stream.mockReset();
    says(JSON.stringify(PLAN));
    analytics.events = [];
    printed = collectLogs();
  });
  // 这个文件里的每一条，不管成没成，跑完都查一遍
  afterEach(() => {
    const kept = inspect([printed, analytics.events], { depth: null, maxStringLength: null, maxArrayLength: null });
    vi.restoreAllMocks();
    expect(kept).not.toMatch(PRIVATE);
  });

  /** 从现在起，模型写的都是这一份 */
  const says = (text: string) => stream.mockImplementation(async () => streamed(text, 1200));
  const auth = (userId = user) => ({ Authorization: `Bearer ${ctx.tokenFor(userId)}` });
  const BODY = { wish: WISH, language: 'zh' };
  const draft = async (body: object = BODY, headers: Record<string, string> = {}) =>
    request(ctx.baseUrl).post('/api/plugins/mine/plan-draft').set({ ...auth(), ...headers }).send(body);
  /** 真的开一条连接发出去，要断就能断；response 是后端这一头 */
  let response: ServerResponse | undefined;
  const openDraft = () => {
    response = undefined;
    (ctx.app.getHttpServer() as Server).once('request', (_req, res) => { response = res; });
    const client = openRequest(`${ctx.baseUrl}/api/plugins/mine/plan-draft`, { method: 'POST', headers: { ...auth(), 'Content-Type': 'application/json' } });
    client.on('error', () => {}); // 自己断开的
    client.end(JSON.stringify(BODY));
    return client;
  };
  /** 走开，等到后端看见连接断了 */
  const leave = async (client: ClientRequest) => {
    const closed = once(response!, 'close');
    client.destroy();
    await closed;
  };
  const soon = (check: () => unknown) => vi.waitFor(check, 10_000);

  it('Scenario 一句话起草：返回名字、开始的话和三段，按输出扣一次点，不多出插件和任务', async () => {
    const res = await draft();
    expect([res.status, res.body]).toEqual([200, PLAN]);
    expect(await ledger()).toEqual([{ reason: 'consume', delta: -1000, tokens: 1200 }]);
    expect(analytics.list()).toEqual([['credits_charged', { millipoints: 1000, kind: 'plugin' }]]);
    const [{ n }] = await ds!.query('SELECT (SELECT count(*) FROM user_plugins) + (SELECT count(*) FROM tasks) AS n');
    expect(Number(n)).toBe(0);
    expect(logged()).toEqual([]);
    // 正常回完，连接关掉不算走开
    expect(stream.mock.calls[0][1].signal.aborted).toBe(false);
  });

  it('给模型的说明用插件的语言，不跟界面走；没起草出来的原因跟界面走', async () => {
    says('Sorry');
    const res = await draft({ ...BODY, language: 'en' }, { 'Accept-Language': 'zh' });
    expect(stream.mock.calls[0][0].map((m: { content: string }) => m.content)).toEqual([PLAN_DRAFT_RULES.en, WISH]);
    expect(res.body).toEqual(NOT_DRAFTED);
    expect((await draft(BODY, { 'Accept-Language': 'en' })).body).toEqual({ message: "It couldn't be drafted this time and nothing was charged. Try again, or write it yourself" });
  });

  it('Scenario 点数不够：402，不调模型', async () => {
    await setBalance(0);
    const res = await draft();
    expect([res.status, res.body]).toEqual([402, NO_CREDITS]);
    expect(stream).not.toHaveBeenCalled();
  });

  it('余额不到 1 点，写完才知道不够：402，不给计划，不扣点', async () => {
    await setBalance(500);
    const res = await draft();
    expect([res.status, res.body]).toEqual([402, NO_CREDITS]);
    expect([await balance(), await ledger()]).toEqual([500, []]);
  });

  it('余额只够一次，同时点了两次：一次成功，一次点数不够，只扣一次', async () => {
    await setBalance(1000);
    let write!: () => void;
    const written = new Promise<void>((resolve) => { write = resolve; });
    stream.mockImplementation(async () => { await written; return streamed(JSON.stringify(PLAN), 1200); });
    const both = [draft(), draft()];
    await soon(() => expect(stream).toHaveBeenCalledTimes(2)); // 两次都查过余额了
    write();
    expect((await Promise.all(both)).map((res) => res.status).sort()).toEqual([200, 402]);
    expect([await balance(), await ledger()]).toEqual([0, [{ reason: 'consume', delta: -1000, tokens: 1200 }]]);
  });

  // 起草成功也扣了点，存不上的话用户只会看到出错
  it('模型写了空字符、半个 emoji：起草回来的每一处文字都存得进库，照它新建插件存得上', async () => {
    const bad = '\uDE00\u0000\uD83D';
    says(JSON.stringify(PLAN, (_key, value) => (typeof value === 'string' ? `${value.slice(0, 1)}${bad}${value.slice(1)}${bad}` : value)));
    const { name, ...plan } = (await draft()).body;
    const saved = await request(ctx.baseUrl).post('/api/plugins/mine').set(auth()).send({ name, icon: PUSHUPS.icon, intro: PUSHUPS.intro, abilities: [], plan });
    expect(saved.status).toBe(201);
    expect((await ds!.query('SELECT package FROM user_plugins WHERE id = $1', [saved.body.id]))[0].package).toEqual(PUSHUPS);
  });

  it('不能新建插件的用户：403，不调模型', async () => {
    const res = await draft(BODY, auth(other));
    expect([res.status, res.body.message]).toEqual([403, '你还不能新建或编辑插件']);
    expect(stream).not.toHaveBeenCalled();
  });

  it('那段话没写、太长：400，写明原因，指到 wish；刚好 300 个字符可以；类型、语言不对 400', async () => {
    const tooLong = '想练什么最多 300 个字符';
    for (const [wish, reason] of [['', '还没写想练什么'], [' \n ', '还没写想练什么'], ['练'.repeat(301), tooLong]]) {
      const res = await draft({ ...BODY, wish });
      expect([res.status, res.body]).toEqual([400, { message: reason, issues: [{ path: 'wish', reason }] }]);
    }
    for (const body of [{ language: 'zh' }, { ...BODY, wish: 5 }, { wish: WISH }, { ...BODY, language: 'fr' }]) expect((await draft(body)).status).toBe(400);
    expect(stream).not.toHaveBeenCalled();
    expect((await draft({ ...BODY, wish: ` ${'练'.repeat(300)} ` })).status).toBe(200);
  });

  class ServiceError extends Error {}
  it.each<[string, () => Promise<unknown>, string]>([
    ['写回来的不是合格的 JSON，JSON.parse 的报错会带出这一段', async () => streamed('{"name": 膝盖有旧伤，慢慢练俯卧撑}', 900), 'not-json'],
    ['认不出任何练习', async () => streamed(JSON.stringify({ ...PLAN, stages: [{ ...PLAN.stages[0], practices: [] }] }), 900), 'unusable'],
    ['模型库抛错，message、code、cause 里都带着用户的话', async () => { throw Object.assign(new ServiceError(WISH), { code: WISH, cause: new Error(WISH) }); }, 'ServiceError'],
  ])('Scenario 没起草出来、Scenario 出错时日志里也没有写的话（%s）：502，不扣点，日志只有一行种类', async (_what, answer, kind) => {
    stream.mockImplementation(answer);
    const res = await draft();
    expect([res.status, res.body]).toEqual([502, NOT_DRAFTED]);
    expect(printed).toEqual(failedLog(kind));
    await expectNotCharged();
  });

  it('Scenario 没起草出来（超过 50 秒）：502，不扣点，日志只写超时', async () => {
    const clock = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(clock.signal);
    stream.mockReturnValue(new Promise(() => {}));
    const sent = draft();
    await soon(() => expect(stream).toHaveBeenCalledOnce());
    clock.abort(new DOMException('aborted due to timeout', 'TimeoutError'));
    const res = await sent;
    expect([res.status, res.body]).toEqual([502, NOT_DRAFTED]);
    expect(printed).toEqual(failedLog('timeout'));
    await expectNotCharged();
  });

  // 这时 Nest 会把错误原样记成 ERROR；也说明上面收日志的办法收得到 Nest 自己打的
  it('扣点时库出错：500，Nest 照常记下来，里面没有用户的话', async () => {
    vi.spyOn(CreditService.prototype, 'consume').mockRejectedValue(new Error('连不上库'));
    const res = await draft();
    expect(res.status).toBe(500);
    expect(logged()).toEqual([['error', expect.objectContaining({ message: '连不上库' })]]);
  });

  describe('Scenario 起草到一半走开', () => {
    const leftLog = () => [['log', `起草计划没成功 user=${user}：aborted`]];

    it('请求断开：模型收到取消，不扣点，不写响应，不当出错记；模型库照样把写好的交回来也不要', async () => {
      let signal!: AbortSignal;
      stream.mockImplementation(async (_messages, options) => {
        signal = options.signal;
        return (async function* () { yield* streamed(JSON.stringify(PLAN), 1200); await once(signal, 'abort'); })();
      });
      const client = openDraft();
      await soon(() => expect(stream).toHaveBeenCalledOnce());
      expect(signal.aborted).toBe(false);
      client.destroy();

      await soon(() => expect(printed).toEqual(leftLog()));
      expect(signal.aborted).toBe(true);
      expect(response!.writableEnded).toBe(false);
      await expectNotCharged();
    });

    it.each<[string, (left: () => Promise<boolean>) => void]>([
      ['还没轮到控制器', (left) => { gate.mockImplementationOnce(left); }],
      ['正在查余额', (left) => { vi.spyOn(CreditService.prototype, 'hasBalance').mockImplementationOnce(left); }],
    ])('%s的时候人就走了：不调模型，不扣点', async (_when, during) => {
      during(async () => { await leave(client); return true; });
      const client = openDraft();
      await soon(() => expect(printed).toEqual(leftLog()));
      expect(stream).not.toHaveBeenCalled();
      await expectNotCharged();
    });

    it('写完了、正在扣点的时候走开：只扣这一次，不报错', async () => {
      const { consume } = CreditService.prototype;
      vi.spyOn(CreditService.prototype, 'consume').mockImplementationOnce(async function (this: CreditService, ...args) {
        await leave(client);
        await consume.apply(this, args);
      });
      const client = openDraft();
      await soon(() => expect(response?.writableEnded).toBe(true)); // 控制器走到头了
      expect(await ledger()).toEqual([{ reason: 'consume', delta: -1000, tokens: 1200 }]);
      expect(printed).toEqual([]);
    });
  });

  describe('接真的模型库，模型服务是本机假的 DeepSeek', () => {
    type Answer = (res: ServerResponse, streaming?: boolean) => void;
    const JSON_TYPE = { 'Content-Type': 'application/json' };
    /** 写完了。照请求里的 stream 回：不要流式时一次回一整段（现在的 DeepSeek），要流式时按流式的格式回 */
    const wrote = (text: string, usage: object = { completion_tokens: 5000 }): Answer => (res, streaming) => {
      const said = { role: 'assistant', content: text };
      const data = (choice: object) => JSON.stringify({ id: '1', choices: [{ index: 0, finish_reason: 'stop', ...choice }], usage: { prompt_tokens: 10, ...usage } });
      if (streaming) res.writeHead(200, { 'Content-Type': 'text/event-stream' }).end(`data: ${data({ delta: said })}\n\ndata: [DONE]\n\n`);
      else res.writeHead(200, JSON_TYPE).end(data({ message: said }));
    };

    let service: FakeLlmServer;
    let real: ReturnType<typeof createChatModel>;
    let asked: object[];
    let cut: number;
    let answer: Answer;

    beforeAll(async () => {
      service = await startFakeLlmServer((body, res) => {
        res.on('close', () => { if (!res.writableEnded) cut++; });
        asked.push(body);
        answer(res, body.stream);
      });
      real = createChatModel(new ConfigService<Record<string, unknown>>({ deepseek: { api_key: 'k', base_url: service.url } }));
    });
    afterAll(() => service?.close());
    beforeEach(() => {
      asked = [];
      cut = 0;
      stream.mockImplementation((...args: Parameters<typeof real.stream>) => real.stream(...args));
    });

    it.each([
      ['不开流式，现在的 DeepSeek', { stream: false }],
      ['换成开着流式的', { stream: true, stream_options: { include_usage: true } }],
    ])('发出去的请求体里只有固定说明和那段话，没有工具、昵称、习惯；除了模型服务哪儿也不连，什么都不打；用量照模型服务给的扣（%s）', async (_which, how) => {
      if (how.stream) {
        const streaming = new ChatOpenAI({ apiKey: 'k', configuration: { baseURL: service.url }, modelName: 'deepseek-chat', streaming: true, temperature: 0.3 });
        stream.mockImplementation((...args: Parameters<typeof real.stream>) => streaming.stream(...args));
      }
      answer = wrote(JSON.stringify(PLAN));
      const fetched = vi.spyOn(globalThis, 'fetch');
      const res = await draft();
      expect([res.status, res.body]).toEqual([200, PLAN]);
      expect(asked).toEqual([{
        model: 'deepseek-chat', temperature: 0.3, ...how,
        messages: [{ role: 'system', content: PLAN_DRAFT_RULES.zh }, { role: 'user', content: WISH }],
      }]);
      expect(fetched.mock.calls.map(([url]) => new URL(String(url)).hostname)).toEqual(['127.0.0.1']);
      expect(printed).toEqual([]);
      expect(await ledger()).toEqual([{ reason: 'consume', delta: -2000, tokens: 5000 }]);
    });

    it.each([['给的是 0', { completion_tokens: 0 }], ['没给输出量', {}]])('用量%s：按写回来的长度扣，不白写一份', async (_what, usage) => {
      const text = JSON.stringify(PLAN);
      answer = wrote(text, usage);
      expect((await draft()).status).toBe(200);
      expect(await ledger()).toEqual([{ reason: 'consume', delta: -1000, tokens: Math.ceil(text.length / 2) }]);
    });

    // 模型库自己默认再试 6 次，越等越久，加起来比 50 秒还长
    it('模型服务一直报 500：再试两次还不行，几秒就回 502，日志写的是哪种错误，不是超时', async () => {
      answer = (res) => { res.writeHead(500, JSON_TYPE).end(JSON.stringify({ error: { message: WISH } })); };
      const res = await draft();
      expect([res.status, res.body]).toEqual([502, NOT_DRAFTED]);
      expect(asked).toHaveLength(3);
      expect(logged()).toEqual(failedLog('InternalServerError'));
      await expectNotCharged();
    }, 20_000);

    it.each<[string, Answer]>([
      ['还没开始回', () => {}],
      ['开始回了、还没回完', (res) => { res.writeHead(200, JSON_TYPE).write('\n'); }],
    ])('模型服务%s的时候走开：和它的连接马上断开，不扣点', async (_when, how) => {
      answer = how;
      const client = openDraft();
      await soon(() => expect(asked).toHaveLength(1));
      expect(cut).toBe(0);
      client.destroy();
      await soon(() => expect(cut).toBe(1));
      await soon(() => expect(logged()).toHaveLength(1));
      await expectNotCharged();
    });

    it.each<[string, Answer, string]>([
      ['不收这个请求，报错里带着用户的话', (res) => { res.writeHead(400, JSON_TYPE).end(JSON.stringify({ error: { message: WISH, type: WISH, code: WISH } })); }, 'BadRequestError'],
      ['回到一半连接断了', (res) => { res.writeHead(200, JSON_TYPE).write(`{"choices":[{"message":{"content":"俯卧撑，${WISH}`); setTimeout(() => res.destroy(), 50); }, 'TypeError'],
      ['回来的正文坏了，库的报错会带出这一段', (res) => { res.writeHead(200, JSON_TYPE).end('{"choices":[{"message":{"content": 膝盖有旧伤，慢慢练俯卧撑}}]}'); }, 'SyntaxError'],
      ['写回来的不是 JSON', wrote(`好的。${WISH}：俯卧撑，打基础 4 周`), 'not-json'],
    ])('模型服务%s：502，不扣点；模型库、Nest 和后端打出来的都没有原文', async (_what, how, kind) => {
      answer = how;
      const res = await draft();
      expect([res.status, res.body]).toEqual([502, NOT_DRAFTED]);
      expect(logged()).toEqual(failedLog(kind));
      await expectNotCharged();
    });
  });
});
