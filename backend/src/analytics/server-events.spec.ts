import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import { AIMessageChunk } from '@langchain/core/messages';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { signAsAlipay, successNotification } from '../billing/alipay/testing/alipay-test-kit';
import { buildServices, insertOrder, PACKAGES } from '../billing/alipay/testing/orders-fixture';
import { BillingService } from '../billing/billing.service';
import { CreditPackage } from '../billing/entities/credit-package.entity';
import { PurchaseOrder } from '../billing/entities/purchase-order.entity';
import { BatchComputeLog } from '../batch-compute/entities/batch-compute-log.entity';
import { BatchComputeService } from '../batch-compute/batch-compute.service';
import { addDays } from '../batch-compute/overdue-reschedule';
import { CalendarSyncAck } from '../calendar-sync/entities/calendar-sync-ack.entity';
import { CalendarSyncService } from '../calendar-sync/calendar-sync.service';
import { ChatService } from '../chat/chat.service';
import { ChatMessage } from '../chat/entities/chat-message.entity';
import { LlmService } from '../chat/llm.service';
import { QuotaService } from '../chat/quota.service';
import { fakeSearch } from '../chat/testing/search-stubs';
import { todayCN } from '../common/date.util';
import { FeedbackService } from '../feedback/feedback.service';
import { PluginChatBridge } from '../plugins/plugin-chat.bridge';
import { PluginConnectionService } from '../plugins/plugin-connection.service';
import { PluginInstallationsService } from '../plugins/plugin-installations.service';
import { PluginRuntime } from '../plugins/plugin-runtime';
import { recipePurposes } from '../plugins/recipes/recipe-purposes';
import { UserPluginsService } from '../plugins/recipes/user-plugins.service';
import { FakePluginProvider } from '../plugins/testing/fake-plugin';
import { createPluginsApp } from '../plugins/testing/plugins-http-fixture';
import { PLUGIN_TOKEN_CRYPTO, TokenCrypto } from '../plugins/token-crypto';
import { Task } from '../tasks/entities/task.entity';
import { TasksService } from '../tasks/tasks.service';
import { TaskUndoService } from '../tasks/task-undo.service';
import { seedTask } from '../tasks/testing/task-seeds';
import { testLanguageSync, testNicknameSync, testSession, tokenFor } from '../testing/session';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { PURGE_ENTITIES } from '../users/testing/purge-entities';
import { UsersController } from '../users/users.controller';
import { UsersService } from '../users/users.service';
import { EVENTS, EventName } from './event-manifest';
import { RecordedAnalytics } from './testing/analytics-stub';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PURGE_ENTITIES);
const ME = '7';
const SERVER_EVENTS = (Object.keys(EVENTS) as EventName[]).filter((name) => EVENTS[name].by === 'server');

describe.skipIf(!ds)('后端记的结果事件（真库、真服务，模型和第三方是替身）', () => {
  const analytics = new RecordedAnalytics();
  const a = analytics.asService();
  let me: User;
  let services: ReturnType<typeof build>;
  let plugins: Awaited<ReturnType<typeof createPluginsApp>>;
  let searchError: Error | undefined;
  let connectorError: Error | undefined;
  let actionResult: () => unknown;

  // ── 模型按剧本回复 ──
  let script: Array<() => AIMessageChunk>;
  const reply = (content: string, tokens = 5) => () => {
    const m = new AIMessageChunk({ content });
    (m as unknown as { usage_metadata: unknown }).usage_metadata = { output_tokens: tokens, input_tokens: 0, total_tokens: tokens };
    return m;
  };
  const call = (name: string, args: Record<string, unknown> = {}) => () =>
    new AIMessageChunk({ content: '', tool_calls: [{ name, args, id: `call-${name}`, type: 'tool_call' }] });

  const feishu = new FakePluginProvider({
    id: 'feishu-notes',
    connector: {
      authorizeUrl: () => 'https://example.feishu.cn',
      exchangeCode: async () => ({ accessToken: 'a', refreshToken: 'r', accessExpiresAt: new Date(Date.now() + 3_600_000), refreshExpiresAt: null, scopes: '' }),
      refresh: async () => { throw new Error('不会用到'); },
      onConnected: async () => { if (connectorError) throw connectorError; },
    },
  });
  feishu.onHandleAction = async () => actionResult();

  function build() {
    const repo = ds!;
    // 不设排期时段，免得凌晨跑测试时聊天被挡
    const config = new ConfigService({ 'llm.provider': 'deepseek', llm: { provider: 'deepseek' }, deepseek: { api_key: 'k' }, batch_compute: { window_start_hour: 0, window_end_hour: 0 } });
    const billing = buildServices(ds!, 'dev_test', undefined, a);
    const tasks = new TasksService(repo.getRepository(Task), ds!, new TaskUndoService(ds!), a);
    const users = new UsersService(repo.getRepository(User), a);
    const bridge = plugins.moduleRef.get(PluginChatBridge);
    const search = { ...fakeSearch({ enabled: true }), search: async () => { if (searchError) throw searchError; return [{ title: 't', url: 'https://x.example', content: 'c' }]; } };
    const llm = new LlmService(config, tasks, users, search as never, billing.credit, a, bridge);
    (llm as unknown as { llm: unknown }).llm = {
      bindTools: () => ({
        invoke: async () => {
          const next = script.shift();
          if (!next) throw new Error('模型出错');
          return next();
        },
      }),
    };
    const chat = new ChatService(repo.getRepository(ChatMessage), llm, new QuotaService(billing.credit, config), tasks, a, bridge);
    const batchOf = (output: unknown[]) => new BatchComputeService(
      repo.getRepository(User), repo.getRepository(Task), repo.getRepository(BatchComputeLog),
      { llm: { invoke: async () => ({ content: JSON.stringify(output) }) } } as never, a,
    );
    return {
      ...billing, tasks, users, chat, batchOf,
      iap: new BillingService(repo.getRepository(CreditPackage), repo.getRepository(PurchaseOrder), config, billing.credit, a),
      usersController: new UsersController(users, testNicknameSync(ds!), testLanguageSync(ds!), a),
      session: testSession(ds!, { credits: billing.credit, analytics: a }),
      calendar: new CalendarSyncService(repo.getRepository(CalendarSyncAck), a),
      feedback: new FeedbackService(ds!, a),
      installations: plugins.moduleRef.get(PluginInstallationsService),
      runtime: plugins.moduleRef.get(PluginRuntime),
      userPlugins: plugins.moduleRef.get(UserPluginsService),
      connections: plugins.moduleRef.get(PluginConnectionService),
    };
  }

  beforeAll(async () => {
    const { credit } = buildServices(ds!, 'dev_test', undefined, a);
    plugins = await createPluginsApp(
      ds!, [feishu],
      [{ provide: PLUGIN_TOKEN_CRYPTO, useValue: new TokenCrypto({ '1': Buffer.alloc(32, 1).toString('base64') }, '1') }],
      { allowedUserIds: ['*'], credits: credit, analytics: a, model: { invoke: async () => reply('写好了', 4500)() } as never },
    );
    services = build();
  });
  afterAll(async () => {
    await plugins?.app.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query(`TRUNCATE ${ds!.entityMetadatas.map((m) => m.tableName).join(', ')} RESTART IDENTITY CASCADE`);
    await ds!.query(`INSERT INTO users (id, nickname) VALUES (7, '小明')`);
    await ds!.query('INSERT INTO user_credits (user_id, balance) VALUES (7, 1000000)');
    for (const p of PACKAGES) {
      await ds!.query(
        `INSERT INTO credit_packages (code, name, credit_count, billing_type, price_ios_cents, price_android_cents, ios_product_id) VALUES ($1, $2, $3, 2, $4, $4, $1)`,
        [p.code, p.name, p.creditCount, p.price],
      );
    }
    me = await ds!.getRepository(User).findOneByOrFail({ id: ME });
    script = [];
    searchError = connectorError = undefined;
    actionResult = () => ({ toast: '好了' });
    analytics.events = [];
  });

  // ── 做一件事 ──
  const say = async (content: string, ...rest: [inputType?: number, context?: never, entry?: string]) => {
    const [inputType = 1, context, entry] = rest;
    const frames: string[] = [];
    for await (const f of services.chat.handleMessage(me, content, inputType, context, entry)) frames.push(f);
    return frames;
  };
  const today = () => todayCN('Asia/Shanghai');
  const createTaskCall = (over: Record<string, unknown> = {}) => call('create_task', { level: 4, title: '买菜', period_start: today(), period_end: today(), ...over });
  const logDraft = () => {
    const { draft } = recipePurposes('zh')[0].examples[0];
    return { version: 1, language: 'zh', ...draft };
  };
  const newRecipe = async (pkg: unknown = logDraft()) => {
    const { id } = await services.userPlugins.create(me, pkg, 'zh');
    analytics.events = [];
    return id;
  };
  const saveCall = (id: string) => call(`plugin_${id.replace(/-/g, '_')}__add_record`, { f1: 2 });
  const connect = async (q: { code?: string; error?: string }) => {
    await ds!.query(
      `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at) VALUES ('s', 7, 'feishu-notes', 'v', now(), now() + interval '5 minutes')`,
    );
    return services.connections.handleCallback({ state: 's', ...q });
  };

  /** 每个后端记的事件：怎么触发、应当记下什么。清单里加了事件而这里没加会红 */
  const triggers: Partial<Record<EventName, { run: () => Promise<unknown>; props: Array<Record<string, unknown>> }>> = {
    account_first_seen: { run: () => services.session.resolve(tokenFor('8')), props: [{}] },
    setting_changed: {
      run: () => services.users.updateSettings(ME, { workStartTime: '10:30', voiceReplyEnabled: false }),
      props: [{ key: 'voiceReplyEnabled' }, { key: 'workStartTime' }],
    },
    message_sent: {
      run: () => { script = [reply('好')]; return say('记'.repeat(21), 2, undefined, 'task_inline'); },
      props: [{ entry: 'task_inline', input: 'voice', length_bucket: '21_100' }],
    },
    reply_finished: {
      run: () => { script = [call('query_tasks'), reply('没有任务', 42)]; return say('今天有什么'); },
      props: [{ ok: true, duration_ms: expect.any(Number), tool_count: 1, output_tokens: 42 }],
    },
    reply_blocked: {
      run: async () => {
        await ds!.query('UPDATE user_credits SET balance = 0');
        await expect(say('你好')).rejects.toMatchObject({ status: 402 });
      },
      props: [{ reason: 'insufficient_credits' }],
    },
    tool_used: {
      run: () => { script = [call('query_tasks'), call('update_task', { task_id: '999', title: 'x' }), reply('没找到')]; return say('改一下'); },
      props: [{ tool: 'query_tasks', ok: true }, { tool: 'update_task', ok: false }],
    },
    task_created: {
      run: () => { script = [createTaskCall(), reply('好')]; return say('明天买菜'); },
      props: [{ level: 4, via: 'chat' }],
    },
    task_changed: {
      run: async () => {
        const task = await seedTask(ds!, ME, { title: '晨跑', period_start: today(), period_end: today() });
        script = [call('update_task', { task_id: String(task.id), start_time: '20:00' }), reply('好')];
        await say('改到晚上八点');
      },
      props: [{ level: 4, change: 'rescheduled', via: 'chat' }],
    },
    task_completion_toggled: {
      run: async () => {
        const day = addDays(today(), 2);
        const task = await seedTask(ds!, ME, { period_start: day, period_end: day });
        await services.tasks.setDailyTaskCompletion(String(task.id), ME, true, 'Asia/Shanghai');
      },
      props: [{ done: true, days_from_plan: -2 }],
    },
    task_deleted: {
      run: async () => { await services.tasks.deleteDailyTask(String((await seedTask(ds!, ME)).id), ME); },
      props: [{ level: 4, via: 'page' }],
    },
    change_undone: {
      run: async () => {
        await services.tasks.deleteDailyTask(String((await seedTask(ds!, ME)).id), ME);
        await services.tasks.undoLastChange(ME);
      },
      props: [{}],
    },
    overdue_moved: {
      run: async () => {
        for (const back of [1, 2]) {
          const day = addDays(today(), -back);
          await seedTask(ds!, ME, { period_start: day, period_end: day });
        }
        await services.batchOf([]).runForUser(me);
      },
      props: [{ count: 2 }],
    },
    calendar_synced: {
      run: async () => {
        await services.calendar.recordAck(ME, today(), 12, 1);
        await services.calendar.recordAck(ME, today(), 0, 2);
      },
      props: [{ ok: true, count: 12 }, { ok: false, count: 0 }],
    },
    plugin_installed: { run: () => services.installations.install(ME, 'feishu-notes'), props: [{ plugin: 'feishu-notes' }] },
    plugin_uninstalled: {
      run: async () => {
        await services.installations.install(ME, 'feishu-notes');
        await services.installations.uninstall(ME, feishu);
      },
      props: [{ plugin: 'feishu-notes' }],
    },
    plugin_action: {
      run: async () => {
        await services.installations.install(ME, 'feishu-notes');
        await services.runtime.handleAction(me, 'feishu-notes', { action: 'add_note', text: '我写的话' });
      },
      props: [{ plugin: 'feishu-notes', action: 'add_note', ok: true }],
    },
    plugin_created: {
      run: () => services.userPlugins.create(me, { ...logDraft(), remind: { times: ['09:00'], days: [1], text: '喝了几杯' } }, 'zh'),
      props: [{ purpose: 'log', has_reminder: true }],
    },
    plugin_record_added: {
      run: async () => { const id = await newRecipe(); script = [saveCall(id), reply('记好了')]; await say('喝了两杯水'); },
      props: [{ via: 'chat' }],
    },
    account_connection: { run: () => connect({ code: 'c' }), props: [{ provider: 'feishu', result: 'ok' }] },
    order_created: { run: () => services.orders.createOrder(ME, { packageCode: 'standard' }), props: [{ package: 'standard', amount_cents: 1000 }] },
    order_paid: { run: () => services.orders.createOrder(ME, { packageCode: 'standard' }), props: [{ package: 'standard', amount_cents: 1000 }] },
    order_refunded: {
      run: async () => {
        await ds!.query('UPDATE user_credits SET balance = 0');
        const { orderId } = await services.orders.createOrder(ME, { packageCode: 'starter' });
        await services.refunds.requestRefund(ME, orderId);
      },
      props: [{ package: 'starter', amount_cents: 100 }],
    },
    credits_charged: {
      run: () => { script = [call('web_search', { query: '天气' }), reply('下雨', 4501)]; return say('明天下雨吗'); },
      props: [{ millipoints: 15_000, kind: 'search' }, { millipoints: 2000, kind: 'chat' }],
    },
    feedback_submitted: { run: () => services.feedback.submit(ME, { content: '我写的话', category: 'idea' }), props: [{ category: 'idea' }] },
  };

  it.each(SERVER_EVENTS)('%s：会触发，字段齐全、合规', async (name) => {
    const trigger = triggers[name];
    expect(trigger, `清单里的 ${name} 没有触发它的测试`).toBeDefined();
    await trigger!.run();
    expect(analytics.of(name)).toEqual(trigger!.props);
    for (const e of analytics.events) {
      expect(Object.keys(e.props).sort(), e.name).toEqual(Object.keys(EVENTS[e.name].fields).sort());
      expect(e.user).toBe(name === 'account_first_seen' ? '8' : ME);
    }
  });

  it('订单事件带上订单自己的平台，给没有平台的支付通知用', async () => {
    await triggers.order_refunded!.run();
    expect(analytics.events.filter((e) => e.name.startsWith('order_')).map((e) => [e.name, e.platform]))
      .toEqual([['order_created', 'android'], ['order_paid', 'android'], ['order_refunded', 'android']]);
  });

  it('网页下的单，订单事件记成网页', async () => {
    await services.orders.createOrder(ME, { packageCode: 'standard', platform: 'web' });
    expect(analytics.events.filter((e) => e.name.startsWith('order_')).map((e) => [e.name, e.platform]))
      .toEqual([['order_created', 'web'], ['order_paid', 'web']]);
  });

  it.each(SERVER_EVENTS)('%s：记的时候一直没有回应，业务也照常做完', async (name) => {
    const record = vi.spyOn(analytics, 'record').mockReturnValue(new Promise(() => {}));
    try {
      await triggers[name]!.run();
      expect(record.mock.calls.map((c) => c[1])).toContain(name);
    } finally {
      record.mockRestore();
    }
  }, 5_000);

  it('一次聊天按发生的先后记', async () => {
    script = [createTaskCall(), reply('好', 9)];
    await say('明天买菜');
    expect(analytics.events.map((e) => e.name)).toEqual(['message_sent', 'task_created', 'tool_used', 'credits_charged', 'reply_finished']);
  });

  describe('聊天', () => {
    it.each([[1, '1_20'], [20, '1_20'], [21, '21_100'], [100, '21_100'], [101, '101_500'], [500, '101_500']])('%i 个字记成 %s', async (n, bucket) => {
      script = [reply('好')];
      await say('字'.repeat(n));
      expect(analytics.of('message_sent')).toEqual([{ entry: 'chat', input: 'text', length_bucket: bucket }]);
    });

    it('模型出错：记回复失败，错误照原样抛给调用方', async () => {
      script = [call('query_tasks')];
      await expect(say('你好')).rejects.toThrow('模型出错');
      expect(analytics.of('reply_finished')).toEqual([{ ok: false, duration_ms: expect.any(Number), tool_count: 1, output_tokens: 0 }]);
    });

    it('工具参数不对抛错的也算用过，记成没成功', async () => {
      script = [call('delete_task', {}), reply('没办成')];
      await say('删掉');
      expect(analytics.of('tool_used')).toEqual([{ tool: 'delete_task', ok: false }]);
      expect(analytics.of('reply_finished')).toMatchObject([{ ok: true, tool_count: 1 }]);
    });

    it('联网搜索没搜到、点数退回了：不记扣点', async () => {
      searchError = new Error('超时');
      script = [call('web_search', { query: '天气' }), reply('没查到')];
      await say('明天下雨吗');
      expect(analytics.of('credits_charged')).toEqual([{ millipoints: 1000, kind: 'chat' }]);
    });

    it('点数不够扣：没扣成就不记', async () => {
      await ds!.query('UPDATE user_credits SET balance = 500');
      script = [reply('好')];
      await say('你好');
      expect(analytics.of('credits_charged')).toEqual([]);
      expect(analytics.of('reply_finished')).toMatchObject([{ ok: true }]);
    });

    it('在回答插件到点问的那句：记一条的来源是提醒', async () => {
      const id = await newRecipe({ ...logDraft(), remind: { times: ['09:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '喝了几杯' } });
      script = [saveCall(id), reply('记好了')];
      await say('两杯', 1, { type: 'plugin', pluginId: id } as never, 'plugin_ask');
      expect(analytics.of('plugin_record_added')).toEqual([{ via: 'reminder' }]);
      expect(analytics.of('tool_used')).toEqual([{ tool: 'plugin_custom__add_record', ok: true }]);
    });

    it('没记上的不算记了一条', async () => {
      const id = await newRecipe();
      script = [call(`plugin_${id.replace(/-/g, '_')}__add_record`, {}), reply('没记上')];
      await say('喝水');
      expect(analytics.of('plugin_record_added')).toEqual([]);
    });
  });

  describe('任务', () => {
    const taskCreatedVia = (over: Partial<Task>) =>
      services.tasks.createTask({ userId: ME, level: 4, title: 'x', periodStart: today(), periodEnd: today(), source: 1, status: 1, ...over });

    it('按拆解方案建的目标和练习记成 plugin', async () => {
      await taskCreatedVia({ level: 2, planId: 'plan-expression-12w', planStartStage: 1, planStartedOn: today() });
      await taskCreatedVia({ planPractice: 'P1' });
      expect(analytics.of('task_created')).toEqual([{ level: 2, via: 'plugin' }, { level: 4, via: 'plugin' }]);
    });

    it('夜间补排建的每条记成 nightly，挪过期任务只记一条', async () => {
      await seedTask(ds!, ME, { level: 2, title: '月目标', period_start: today(), period_end: today() });
      const day = addDays(today(), 3);
      await services.batchOf([{ title: '健身', period_start: day }, { title: '读书', period_start: day }]).runForUser(me);
      expect(analytics.list()).toEqual([['task_created', { level: 4, via: 'nightly' }], ['task_created', { level: 4, via: 'nightly' }]]);
    });

    const change = async (fields: Partial<Task>, seed: Record<string, unknown> = {}) => {
      const task = await seedTask(ds!, ME, { period_start: today(), period_end: today(), ...seed });
      await services.tasks.updateTask(String(task.id), ME, fields, undefined, 'Asia/Shanghai');
      return analytics.list();
    };

    it('聊天里标成完成：记勾选，不记修改', async () => {
      expect(await change({ status: 2 })).toEqual([['task_completion_toggled', { done: true, days_from_plan: 0 }]]);
    });
    it('只改标题：edited；同时改了日期：rescheduled，只记一条', async () => {
      expect(await change({ title: '新标题' })).toEqual([['task_changed', { level: 4, change: 'edited', via: 'chat' }]]);
      analytics.events = [];
      expect(await change({ title: '新标题', periodStart: addDays(today(), 1), periodEnd: addDays(today(), 1) }))
        .toEqual([['task_changed', { level: 4, change: 'rescheduled', via: 'chat' }]]);
    });
    it('取消任务、目标标成完成：算修改', async () => {
      expect(await change({ status: 3 })).toEqual([['task_changed', { level: 4, change: 'edited', via: 'chat' }]]);
      analytics.events = [];
      expect(await change({ status: 2 }, { level: 2 })).toEqual([['task_changed', { level: 2, change: 'edited', via: 'chat' }]]);
    });
    it('目标记成没做到：算修改，不算勾选', async () => {
      expect(await change({ status: 4, outcomeNote: '加班太多' }, { level: 2 })).toEqual([['task_changed', { level: 2, change: 'edited', via: 'chat' }]]);
    });
    it('改成和原来一样的、任务不存在：不记', async () => {
      expect(await change({ title: '晨跑' }, { title: '晨跑' })).toEqual([]);
      await services.tasks.updateTask('999', ME, { title: 'x' });
      expect(await services.tasks.deleteTask('999', ME)).toBe(false);
      expect(await services.tasks.undoLastChange(ME)).toHaveProperty('error');
      expect(analytics.list()).toEqual([]);
    });

    it('重复勾选只记一次；取消勾选另记；晚做是正数', async () => {
      const day = addDays(today(), -3);
      const id = String((await seedTask(ds!, ME, { period_start: day, period_end: day })).id);
      for (const done of [true, true, false]) await services.tasks.setDailyTaskCompletion(id, ME, done, 'Asia/Shanghai');
      expect(analytics.of('task_completion_toggled')).toEqual([{ done: true, days_from_plan: 3 }, { done: false, days_from_plan: 3 }]);
    });

    it('资料里的时区不对也不影响勾选', async () => {
      const id = String((await seedTask(ds!, ME)).id);
      expect(await services.tasks.setDailyTaskCompletion(id, ME, true, '不是时区')).toMatchObject({ status: 2 });
      expect(analytics.of('task_completion_toggled')).toEqual([{ done: true }]);
    });

    it('聊天里删：via 是 chat', async () => {
      const id = String((await seedTask(ds!, ME, { level: 3 })).id);
      expect(await services.tasks.deleteTask(id, ME)).toBe(true);
      expect(analytics.list()).toEqual([['task_deleted', { level: 3, via: 'chat' }]]);
    });
  });

  describe('插件', () => {
    it('重复安装、没装过就卸载：不记', async () => {
      await services.installations.uninstall(ME, feishu);
      await services.installations.install(ME, 'feishu-notes');
      await services.installations.install(ME, 'feishu-notes');
      expect(analytics.list()).toEqual([['plugin_installed', { plugin: 'feishu-notes' }]]);
    });

    it('新建自建插件：新建和装上各一条；删除记卸载', async () => {
      const { id } = await services.userPlugins.create(me, logDraft(), 'zh');
      await services.userPlugins.remove(id, ME);
      expect(await services.userPlugins.remove(id, ME)).toBe(false);
      expect(analytics.list()).toEqual([
        ['plugin_installed', { plugin: 'custom' }],
        ['plugin_created', { purpose: 'log', has_reminder: false }],
        ['plugin_uninstalled', { plugin: 'custom' }],
      ]);
    });

    it('认不出用途的（混着搭的）不带用途', async () => {
      const { daily: _daily, ...rest } = logDraft() as Record<string, unknown>;
      await services.userPlugins.create(me, { ...rest, page: { show: 'text', text: '说明' } }, 'zh');
      expect(analytics.of('plugin_created')).toEqual([{ has_reminder: false }]);
    });

    it.each<[string, () => unknown]>([
      ['插件说没办成', () => ({ failed: true, toast: '飞书暂时不可用' })],
      ['抛错', () => { throw new Error('坏了'); }],
      ['返回的东西不合格', () => ({ page: 1 })],
    ])('动作没成功：%s', async (_what, result) => {
      actionResult = result;
      await services.installations.install(ME, 'feishu-notes');
      const outcome = await services.runtime.handleAction(me, 'feishu-notes', { action: 'add_note' }).catch(() => 'threw');
      expect(outcome).not.toHaveProperty('failed');
      expect(analytics.of('plugin_action')).toEqual([{ plugin: 'feishu-notes', action: 'add_note', ok: false }]);
    });

    it('账号连接：拒绝授权、第一次设置失败、链接失效（不知道是谁，不记）', async () => {
      await connect({ error: 'access_denied' });
      connectorError = new Error('建表失败');
      await connect({ code: 'c' });
      await services.connections.handleCallback({ state: 'unknown', code: 'c' });
      expect(analytics.of('account_connection')).toEqual([
        { provider: 'feishu', result: 'denied' }, { provider: 'feishu', result: 'setupFailed' },
      ]);
    });

    it('插件里用模型：扣点记成 plugin', async () => {
      await services.userPlugins.tryWrite(me, { mode: 'write', prompt: '写周报', material: '' } as never, 'zh');
      expect(analytics.list()).toEqual([['credits_charged', { millipoints: 1000, kind: 'plugin' }]]);
    });
  });

  describe('订单', () => {
    const production = () => buildServices(ds!, 'production', undefined, a);
    const pending = async () => {
      const order = await insertOrder(ds!, ME, { outTradeNo: 'ap1abc', amountCents: 1000, credits: 1200 });
      await ds!.query(`UPDATE purchase_orders SET package_id = (SELECT id FROM credit_packages WHERE code = 'standard')`);
      return order;
    };
    const notify = () => successNotification({ total_amount: '10.00' });

    it('同一订单的付款通知到两次、又被对账查到：只记一次到账', async () => {
      const { orders } = production();
      const order = await pending();
      expect(await orders.handleNotify(notify())).toBe('success');
      expect(await orders.handleNotify(notify())).toBe('success');
      await orders.applyTrade(order, { state: 'paid', totalAmountCents: 1000, tradeNo: 't' } as never);
      expect(analytics.list()).toEqual([['order_paid', { package: 'standard', amount_cents: 1000 }]]);
    });

    it('支付宝那边全额退款，通知到两次：只记一次退款', async () => {
      const { orders } = production();
      await pending();
      await orders.handleNotify(notify());
      analytics.events = [];
      const closed = signAsAlipay({ ...notify(), trade_status: 'TRADE_CLOSED', refund_fee: '10.00', gmt_refund: '2026-12-29 10:00:00' });
      expect(await orders.handleNotify(closed)).toBe('success');
      expect(await orders.handleNotify(closed)).toBe('success');
      expect(analytics.list()).toEqual([['order_refunded', { package: 'standard', amount_cents: 1000 }]]);
    });

    it('苹果内购：同一张收据验两次，只记一次到账', async () => {
      const axios = (await import('axios')).default;
      const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { status: 0 } });
      await services.iap.verifyIap(ME, 'receipt', 'premium');
      await services.iap.verifyIap(ME, 'receipt', 'premium');
      post.mockRestore();
      expect(analytics.list()).toEqual([['order_paid', { package: 'premium', amount_cents: 2500 }]]);
      expect(analytics.events[0].platform).toBe('ios');
    });

    it('没有套餐的旧订单：只记金额', async () => {
      const order = await insertOrder(ds!, ME, { amountCents: 500 });
      await services.orders.settleOrder(order.id, null);
      expect(analytics.of('order_paid')).toEqual([{ amount_cents: 500 }]);
    });
  });

  describe('账号和设置', () => {
    it('不是第一次来：不记首次', async () => {
      await services.session.resolve(tokenFor('8'));
      await services.session.resolve(tokenFor('8'));
      expect(analytics.of('account_first_seen')).toHaveLength(1);
    });

    it('同时来的两个首次请求只记一次', async () => {
      await Promise.all([1, 2, 3].map(() => services.session.resolve(tokenFor('8'))));
      expect(analytics.of('account_first_seen')).toHaveLength(1);
    });

    it('存了和原来一样的值（登录后的时区同步）、引导完成标记：不记', async () => {
      await services.users.updateSettings(ME, { timezone: me.timezone, workStartTime: me.workStartTime.slice(0, 5), onboardingCompleted: true });
      expect(analytics.list()).toEqual([]);
    });

    it('改昵称：记字段名；和原来一样的不记', async () => {
      await services.usersController.updateSettings(me, undefined, undefined, ME, { nickname: '小明' });
      await services.usersController.updateSettings(me, undefined, undefined, ME, { nickname: '大明' });
      expect(analytics.list()).toEqual([['setting_changed', { key: 'nickname' }]]);
    });
  });
});
