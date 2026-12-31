import { describe, it, expect, afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { AIMessageChunk } from '@langchain/core/messages';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AnalyticsService } from '../analytics/analytics.service';
import { RecordedAnalytics } from '../analytics/testing/analytics-stub';
import type { Language } from '../i18n/language';
import { runWithLanguage } from '../i18n/language-context';
import { GoalPlanProvider } from '../plugins/goal-plans/goal-plan.provider';
import { GOAL_PLANS_DIR, loadGoalPlans } from '../plugins/goal-plans/plan-file';
import type { PracticePlan } from '../plugins/goal-plans/practice-plan';
import { PLUGIN_PROVIDERS } from '../plugins/plugin.types';
import { FAKE_CHAT_CARD, FakePluginProvider, makeFakeCapability } from '../plugins/testing/fake-plugin';
import { SessionModule } from '../session/session.module';
import { Task } from '../tasks/entities/task.entity';
import { TaskPlanService } from '../tasks/task-plan.service';
import { seedTask, seedUser } from '../tasks/testing/task-seeds';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { PURGE_ENTITIES } from '../users/testing/purge-entities';
import type { ChatContextRequest } from './chat-context';
import { ChatModule } from './chat.module';
import { ChatService } from './chat.service';
import { honestFailureText, planCorrectionHint } from './claim-guard';
import { ChatMessage } from './entities/chat-message.entity';
import { LlmService } from './llm.service';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PURGE_ENTITIES);
afterAll(async () => { await destroyTestDataSource(ds); });

const stage = (name: string, title: string) =>
  ({ name, weeks: 4, outcome: `${name}练成了`, links: [], practices: [{ code: title, title, minutes: 20, timesPerWeek: 3, howTo: `${title}要慢` }] });
const PUSHUPS: PracticePlan = {
  id: 'pushups', language: 'zh', name: '俯卧撑', start: '开始练俯卧撑', stages: [stage('打基础', '跪姿俯卧撑'), stage('上强度', '标准俯卧撑'), stage('冲目标', '递增组')],
};
const [EXPRESSION] = loadGoalPlans(GOAL_PLANS_DIR, { error: (message) => { throw new Error(message); } });
const SAY = '从"打基础"开始：跪姿俯卧撑，周一、周三、周五 19:30，每次 20 分钟。先排 30 天，共 13 次。这样排可以吗？';
const STILL_WAITING = '这次没有改动任何任务。练习还没有照给你看过的那份排，要照它排的话再说一声"行"。';
const CARD_LINE = '· 跪姿俯卧撑 · 19:30-19:50';
const BASE_TOOLS = ['query_tasks', 'create_task', 'update_task', 'delete_task', 'decompose_task', 'undo_last_change', 'sync_calendar', 'update_user_habit'];

// ChatModule 照线上的接法整个建起来：照计划排的服务是可有可无的依赖，漏了导入不会报错，只会悄悄没有这两个工具
describe.skipIf(!ds)('聊天里照练习计划排（真库、真模块，只有模型和插件是替身）', () => {
  class TestInfra {}
  const analytics = new RecordedAnalytics();
  let moduleRef: TestingModule;
  let chat: ChatService;
  let me: string;

  // ── 模型按剧本回复；每一步都看得到这时交给它的消息 ──
  type Step = (messages: Array<{ content: unknown }>) => AIMessageChunk | Promise<AIMessageChunk>;
  let script: Step[];
  /** 每次调模型时最后一条消息 */
  let lastMessages: string[];
  let systemPrompt: string;
  let offered: Array<{ name: string; description: string }>;
  const reply = (content: string): Step => () => new AIMessageChunk({ content });
  const call = (name: string, args: Record<string, unknown> = {}): Step => () =>
    new AIMessageChunk({ content: '', tool_calls: [{ name, args, id: `call-${name}`, type: 'tool_call' }] });
  const lastResult = (messages: Array<{ content: unknown }>) => JSON.parse(String(messages[messages.length - 1].content));
  /** 照工具写好的那句说 */
  const sayIt: Step = (messages) => new AIMessageChunk({ content: lastResult(messages).say });
  const previewIt = (args: Record<string, unknown> = {}) => call('preview_plan', { plan_id: 'pushups', ...args });
  const scheduleIt = call('schedule_plan', { plan_id: 'pushups' });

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
            { provide: AnalyticsService, useValue: analytics },
          ],
          exports: [DataSource, ConfigService, AnalyticsService],
        },
        SessionModule,
        ChatModule,
      ],
    })
      .overrideProvider(PLUGIN_PROVIDERS)
      .useValue([
        // 看计划的卡片和给看怎么排的卡片，插件编号是同一个
        new FakePluginProvider({ id: 'pushups', name: '俯卧撑', practicePlan: PUSHUPS, capabilities: [makeFakeCapability('view_plan', { result: {}, card: FAKE_CHAT_CARD })] }),
        new GoalPlanProvider(EXPRESSION),
      ])
      .compile();
    chat = moduleRef.get(ChatService);
    (moduleRef.get(LlmService) as unknown as { llm: unknown }).llm = {
      bindTools: (tools: typeof offered) => {
        offered = tools;
        return {
          invoke: async (messages: Array<{ content: unknown }>) => {
            systemPrompt = String(messages[0].content);
            lastMessages.push(String(messages[messages.length - 1].content));
            const next = script.shift();
            if (!next) throw new Error('剧本用完了，模型被多调用了一次');
            return next(messages);
          },
        };
      },
    };
  });
  afterAll(async () => { await moduleRef?.close(); });

  beforeEach(async () => {
    await ds!.query(`TRUNCATE ${ds!.entityMetadatas.map((m) => m.tableName).join(', ')} RESTART IDENTITY CASCADE`);
    me = await seedUser(ds!);
    await ds!.query('INSERT INTO user_credits (user_id, balance) VALUES ($1, 50000)', [me]);
    await install('pushups');
    analytics.events = [];
    vi.useFakeTimers({ toFake: ['Date'] });
    at('2026-12-30T14:00'); // 星期三
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const at = (time: string) => vi.setSystemTime(new Date(`${time}:00+08:00`));
  const install = (id: string) => ds!.query('INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2)', [me, id]);
  const uninstall = (id: string) => ds!.query('DELETE FROM plugin_installations WHERE user_id = $1 AND plugin_id = $2', [me, id]);

  /** 用户说一句，模型照剧本走完；返回用户看到的文字 */
  const say = async (content: string, steps: Step[], language: Language = 'zh', context?: ChatContextRequest) => {
    script = [...steps];
    lastMessages = [];
    let text = '';
    const [{ last }] = await ds!.query('SELECT COALESCE(max(id), 0) AS last FROM chat_messages');
    const user = await ds!.getRepository(User).findOneByOrFail({ id: me });
    await runWithLanguage(language, async () => {
      for await (const raw of chat.handleMessage(user, content, 1, context)) {
        const frame = JSON.parse(raw.slice('data: '.length));
        if (frame.type === 'text') text += frame.content;
      }
    });
    expect(script, '剧本没走完').toEqual([]);
    // 库里记的是真的现在，改成假的，24 小时才算得准
    await ds!.query(`UPDATE chat_messages SET created_at = $1::timestamptz + id * interval '1 millisecond' WHERE id > $2`, [new Date(), last]);
    vi.setSystemTime(Date.now() + 60_000);
    return text;
  };
  const tasks = () => ds!.getRepository(Task).find({ order: { id: 'ASC' } });
  const lastReply = async () => (await ds!.getRepository(ChatMessage).find({ where: { role: 2 }, order: { id: 'DESC' }, take: 1 }))[0];

  it('开始练 → 给看 → 行 → 排好：一句话加卡片，说行才建，清单只列第一次', async () => {
    expect(await say('开始练俯卧撑', [previewIt(), sayIt])).toBe(SAY);

    expect(await tasks()).toEqual([]);
    const shown = await lastReply();
    expect(shown.pluginCards).toMatchObject([{ pluginId: 'pushups', pluginName: '俯卧撑', card: { title: '俯卧撑' }, plan: { days: [1, 3, 5], time: '19:30', kind: 'start' } }]);

    expect(await say('行', [scheduleIt, sayIt])).toBe(`排好了，第一次是今晚 19:30。\n${CARD_LINE}`);

    const [goal, ...practices] = await tasks();
    expect(goal).toMatchObject({ level: 2, planId: 'pushups', planSchedule: { preview: shown.id, through: '2027-01-28' } });
    expect(practices).toHaveLength(13);
    // 关联的任务也只有第一次；这一轮没有新卡片
    expect(await lastReply()).toMatchObject({ relatedTaskIds: [practices[0].id], pluginCards: null });
    expect(analytics.of('tool_used')).toEqual([{ tool: 'preview_plan', ok: true }, { tool: 'schedule_plan', ok: true }]);
  });

  it('Scenario 两份一起开始：一条回复里两张卡片，说都行，两份都排进去，各列第一次', async () => {
    await install('plan-expression-12w');
    const expression = { plan_id: 'plan-expression-12w' };
    await say('俯卧撑和表达力都开始练', [previewIt(), call('preview_plan', expression), reply('一个 19:30，一个 20:00，这样排可以吗？')]);
    expect((await lastReply()).pluginCards!.map((c) => c.plan!.time)).toEqual(['19:30', '20:00']);

    expect(await say('都行', [scheduleIt, call('schedule_plan', expression), reply('都排好了')])).toBe(`都排好了\n${CARD_LINE}\n· 朗读3分钟并录音 · 20:00-20:20`);
    expect((await tasks()).filter((t) => t.level === 2).map((t) => t.planId)).toEqual(['pushups', 'plan-expression-12w']);

    const both = '俯卧撑早就排好了，表达力也已经排好了。';
    expect(await say('都行', [scheduleIt, call('schedule_plan', expression), reply(both)])).toBe(both);
  });

  it('Scenario 照计划排好以后只列第一次：模型自己又抄了一遍清单，也只剩系统写的那一行', async () => {
    await say('开始练俯卧撑', [previewIt(), sayIt]);
    expect(await say('行', [scheduleIt, reply('排好了：\n· 跪姿俯卧撑 · 19:30-19:50\n· 跪姿俯卧撑 · 1月1日 19:30-19:50')])).toBe(`排好了：\n${CARD_LINE}`);
  });

  it('Scenario 中间问了一句：答完再说行，照给看过的那份排', async () => {
    await say('开始练俯卧撑，早上七点', [previewIt({ time: '07:00' }), sayIt]);
    await say('跪姿的怎么做', [call('plugin_pushups__view_plan'), reply('膝盖着地，胸口贴近地面再撑起来')]);
    expect((await lastReply()).pluginCards).toEqual([{ pluginId: 'pushups', pluginName: '俯卧撑', card: FAKE_CHAT_CARD }]);
    expect(await say('行，就这样', [scheduleIt, sayIt])).toBe('排好了，第一次是1月1日 07:00。\n· 跪姿俯卧撑 · 2027年1月1日 07:00-07:20');
  });

  it('给看过两份：照最后那份排', async () => {
    await say('开始练俯卧撑', [previewIt(), sayIt]);
    await say('改成早上七点', [previewIt({ time: '07:00' }), sayIt]);
    await say('行', [scheduleIt, sayIt]);
    expect((await tasks())[1].startTime).toBe('07:00:00');
  });

  it('Scenario 没看过不让建：直接要排，什么都没建，结果让秘书先给用户看', async () => {
    await say('开始练俯卧撑', [scheduleIt, reply('我先给你看看怎么排。')]);
    expect(lastMessages[1]).toContain('先用 preview_plan 给他看');
    expect(await tasks()).toEqual([]);
  });

  it('看过不到 24 小时还算数，超过就要重新给看；别的计划、别人看过的都不算', async () => {
    await say('开始练俯卧撑', [previewIt(), sayIt]);
    const refused = async () => {
      await say('行', [scheduleIt, reply('我再给你看一遍。')]);
      expect(lastMessages[1]).toContain('先用 preview_plan 给他看');
      expect(await tasks()).toEqual([]);
    };

    at('2026-12-31T14:01');
    await refused();

    await ds!.query(`UPDATE chat_messages SET plugin_cards = replace(plugin_cards::text, '"pushups"', '"plan-expression-12w"')::jsonb`);
    at('2026-12-31T13:50');
    await refused();

    const other = await seedUser(ds!);
    await ds!.query(`UPDATE chat_messages SET user_id = $1, plugin_cards = replace(plugin_cards::text, '"plan-expression-12w"', '"pushups"')::jsonb`, [other]);
    await refused();

    await ds!.query('UPDATE chat_messages SET user_id = $1', [me]);
    expect(await say('行', [scheduleIt, sayIt])).toContain('排好了');
  });

  it('说行以后、排之前，另一台设备刚好存下新的一份：照说行时看着的那份排', async () => {
    await say('开始练俯卧撑', [previewIt(), sayIt]);
    const { pluginCards } = await lastReply();
    const sevenOnTheWeb = async () => {
      const cards = JSON.stringify(pluginCards!.map((card) => ({ ...card, plan: { ...card.plan!, time: '07:00' } })));
      await ds!.query('INSERT INTO chat_messages (user_id, role, content, input_type, plugin_cards, created_at) VALUES ($1, 2, $2, 1, $3, $4)', [me, '改成早上七点', cards, new Date()]);
      return scheduleIt([]);
    };
    expect(await say('行', [sevenOnTheWeb, sayIt])).toBe(`排好了，第一次是今晚 19:30。\n${CARD_LINE}`);
  });

  it('Scenario 行，不过改成早上七点：先照看过的排好了，就不再给看七点的，也没有新卡片', async () => {
    await say('开始练俯卧撑', [previewIt(), sayIt]);
    const text = await say('行，不过改成早上七点', [scheduleIt, previewIt({ time: '07:00' }), reply('照 19:30 排好了。要改成早上七点的话再说一声。')]);
    expect(text).toBe(`照 19:30 排好了。要改成早上七点的话再说一声。\n${CARD_LINE}`);
    expect(lastMessages[2]).toMatch(/"error":"这份计划这一轮刚照他看过的排好/);
    expect((await lastReply()).pluginCards).toBeNull();
    expect(new Set((await tasks()).slice(1).map((t) => t.startTime))).toEqual(new Set(['19:30:00']));
  });

  it.each([
    ['zh', '行', '已经排好了，第一次今晚 19:30。'], ['zh', '行', '早就帮你排好啦，不用再排。'], ['zh', '行', '已经建好了 ✅'], ['zh', '行', '之前就调整好了。'],
    ['en', 'Yes', "It's scheduled already ✓"], ['en', 'Yes', "It's already scheduled. The first one is tonight at 19:30."],
  ] as const)('早就排好了，又说一次行（%s）：如实说已经排好了，原样发出，任务没变：%s → %s', async (language, yes, answer) => {
    await say('开始练俯卧撑', [previewIt(), sayIt]);
    await say('行', [scheduleIt, sayIt]);
    const before = await tasks();

    expect(await say(yes, [scheduleIt, reply(answer)], language)).toBe(answer);

    expect(await tasks()).toEqual(before);
  });

  it('早就排好了、又说一次行，秘书先查了一遍日程：说早就帮你排好了，也不拦', async () => {
    await say('开始练俯卧撑', [previewIt(), sayIt]);
    await say('行', [scheduleIt, sayIt]);
    const answer = '早就帮你排好了，第一次今晚 19:30。';
    expect(await say('行', [call('query_tasks'), scheduleIt, reply(answer)])).toBe(answer);
  });

  it.each([
    ['zh', '早就排好了。会也删掉了'], ['zh', '早就排好了。明天的会也改好了'], ['zh', '早就排好了，明天的会已经改到三点了'], ['zh', '俯卧撑早就排好了，表达力也安排上了'],
    ['en', "It's already scheduled. I've also changed the meeting to 3pm."],
  ] as const)('早就排好了、又说一次行（%s）：别的没办的事说成办好了，照样拦下：%s', async (language, claim) => {
    await say('开始练俯卧撑', [previewIt(), sayIt]);
    await say('行', [scheduleIt, sayIt]);
    const truth = language === 'zh' ? '练习早就排好了，会我还没动，是哪一个？' : "It's already scheduled. Which meeting do you mean?";
    expect(await say('行，还有明天的会', [scheduleIt, reply(claim), reply(truth)], language)).toBe(truth);
  });

  it('早就排好了、这一轮又给看改到七点的：说已经改成七点了，照样拦下；一份早就排好、一份只给看了，说都排好了也拦，分开说清楚的不拦', async () => {
    await install('plan-expression-12w');
    await say('开始练俯卧撑', [previewIt(), sayIt]);
    await say('行', [scheduleIt, sayIt]);

    const ask = '改成周一、周三、周五 07:00，下一次是1月1日。这样改可以吗？';
    expect(await say('行，改成早上七点', [scheduleIt, previewIt({ time: '07:00' }), reply('已经改成早上七点了'), reply(ask)])).toBe(ask);

    const both = '俯卧撑早就排好了。表达力周一三五 20:00，这样排可以吗？';
    await say('算了，还是原来的', [reply('好，那就不动。')]);
    await ds!.query(`UPDATE chat_messages SET plugin_cards = NULL WHERE plugin_cards::text LIKE '%07:00%'`);
    expect(await say('俯卧撑行，表达力也看看', [scheduleIt, call('preview_plan', { plan_id: 'plan-expression-12w' }), reply('都排好了'), reply(both)])).toBe(both);
  });

  it.each(['已排好，第一次今晚 19:30。', '给你安排上了！', '已经改成早上七点了。', '那就安排好了，第一次今晚 19:30'])('给看过、还没排，说"%s"：不发，纠正一次', async (claim) => {
    expect(await say('开始练俯卧撑', [previewIt(), reply(claim), reply(SAY)])).toBe(SAY);
    expect(await tasks()).toEqual([]);
  });

  it('Scenario 给看过就说排好了：这句不发，纠正一次，重新问用户行不行，没有建任何任务', async () => {
    const text = await say('开始练俯卧撑', [previewIt(), reply('排好了，第一次今晚 19:30'), reply(SAY)]);

    expect(text).toBe(SAY);
    expect(lastMessages[2]).toContain('你这一轮只查询了任务');
    expect(lastMessages[2].endsWith(planCorrectionHint('zh'))).toBe(true);
    expect(await tasks()).toEqual([]);
    // 卡片照样在，下一句说行就能排
    expect(await say('行', [scheduleIt, sayIt])).toContain('排好了');
  });

  describe('上一轮给看过，用户说行', () => {
    beforeEach(() => say('开始练俯卧撑', [previewIt(), sayIt]));

    it.each([
      ['zh', '行', [reply('给你安排上了！第一次今晚 19:30')]], ['zh', '行', [call('query_tasks'), reply('给你安排上了！第一次今晚 19:30')]],
      ['zh', '行，第一次是几号？', [reply('给你安排上了！第一次今晚 19:30')]], ['en', 'Yes, do it', [reply("It's scheduled for tonight at 19:30.")]],
    ] as const)('没有去排就说排好了（%s，%s）：不发，纠正一次，真的排进去', async (language, yes, claims) => {
      const done = await say(yes, [...claims, scheduleIt, sayIt], language);
      expect(done).toMatch(language === 'zh' ? /^排好了，第一次是今晚 19:30。/ : /^You're all set\./);
      expect(await tasks()).toHaveLength(14);
    });

    it('改时间也一样：没有去改就说已经改到七点了，不发；纠正以后还这么说，说明给他看过的还没有排', async () => {
      await say('行', [scheduleIt, sayIt]);
      await say('改到早上七点', [previewIt({ time: '07:00' }), sayIt]);
      const before = await tasks(), claim = reply('已经改到早上七点了');
      expect(await say('行', [claim, claim])).toBe(STILL_WAITING);
      expect(await tasks()).toEqual(before);
    });

    it('还没回话就说别的事，如实的话被误拦了：发的那句也是实话；接着说行就能排', async () => {
      const claim = reply('放心，明天的会已经安排好了');
      expect(await say('明天的会别忘了', [call('query_tasks'), claim, claim])).toBe(STILL_WAITING);
      expect(await say('行', [scheduleIt, sayIt])).toContain('排好了');
    });

    it('英文：说行没去排，纠正以后还说排好了，也是那句', async () => {
      const claim = reply("It's scheduled for tonight at 19:30.");
      expect(await say('Yes', [claim, claim], 'en')).toBe('No tasks were changed this time. Your practice isn\'t scheduled the way you saw yet. Say "yes" to use it.');
    });

    it('让它删别的，没删成却说删掉了：说的是没有办成，不提练习', async () => {
      const claim = reply('周会删掉了');
      expect(await say('把明天的周会删了', [claim, claim])).toBe(honestFailureText('zh'));
    });

    it('照着排过又取消了，再说就按刚才那样：重新给看，不说早就排好了；同意以后真的排进去', async () => {
      await say('行', [scheduleIt, sayIt]);
      const [goal] = await tasks();
      await say('俯卧撑不练了', [call('update_task', { task_id: goal.id, status: 3 }), reply('好，取消了')]);

      expect(await say('就按刚才那样', [scheduleIt, previewIt(), sayIt])).toBe(SAY);
      expect(lastMessages[1]).toMatch(/^\{"error":"用户最近没看过怎么排/);
      expect((await tasks()).map((t) => t.status)).toEqual([3]);
      expect(await say('行', [scheduleIt, sayIt])).toContain('排好了');
    });

    it('用户是在问别的事：查过以后说明天的会已经安排好了，是在说现状，不拦', async () => {
      expect(await say('明天的会安排好了吗', [call('query_tasks'), reply('明天的会已经安排好了')])).toBe('明天的会已经安排好了');
    });

    it('照着排过以后，再说别的已经安排好了，不拦', async () => {
      await say('行', [scheduleIt, sayIt]);
      expect(await say('明天的会别忘了', [call('query_tasks'), reply('放心，明天的会已经安排好了')])).toBe('放心，明天的会已经安排好了');
    });
  });

  it('没装计划的，不去查给看过没有；装着的每份查一次', async () => {
    const looked = vi.spyOn(chat as unknown as { lastPreview: () => Promise<null> }, 'lastPreview');
    await say('你好', [reply('你好')]);
    expect(looked).toHaveBeenCalledTimes(1);
    await uninstall('pushups');
    await say('你好', [reply('你好')]);
    expect(looked).toHaveBeenCalledTimes(1);
  });

  it('纠正以后又给看了一遍：回复下面还是一张卡片，时间也没变', async () => {
    expect(await say('开始练俯卧撑', [previewIt(), reply('排好了'), previewIt(), sayIt])).toBe(SAY);
    expect((await lastReply()).pluginCards).toHaveLength(1);
  });

  it('纠正以后还说排好了：说明还没有改动，再发给看时写好的那句，和下面的卡片对得上；接着说行就能排', async () => {
    expect(await say('开始练俯卧撑', [previewIt(), reply('排好了'), reply('都排好了')])).toBe(`这次还没有改动任何任务。\n${SAY}`);
    expect((await lastReply()).pluginCards).toHaveLength(1);
    expect(await tasks()).toEqual([]);
    expect(await say('行', [scheduleIt, sayIt])).toContain('排好了');
  });

  it('给看了两份、其中一份又改过，纠正以后还说排好了：几句接起来，一句一行，改过的是最后那句', async () => {
    await install('plan-expression-12w');
    const text = await say('俯卧撑和表达力都开始练', [previewIt(), call('preview_plan', { plan_id: 'plan-expression-12w' }), previewIt({ time: '21:00' }), reply('都排好了'), reply('都排好了')]);
    expect(text.split('\n')).toEqual(['这次还没有改动任何任务。', SAY.replace('19:30', '21:00'), expect.stringMatching(/^从"开口与声音"开始：.* 20:00，.*这样排可以吗？$/)]);
  });

  it('给看过、同一轮里又改没改成：发给看成的那句；一份都没给成的，照旧如实说没有办成', async () => {
    const claims = [reply('排好了'), reply('都排好了')], tooLate = previewIt({ time: '23:50' });
    expect(await say('开始练俯卧撑', [previewIt(), tooLate, ...claims])).toBe(`这次还没有改动任何任务。\n${SAY}`);
    expect(await say('改到半夜', [tooLate, ...claims])).toBe(honestFailureText('zh'));
  });

  it.each([
    ['zh', '行', '已经排好了，会也删掉了', '早就排好了，不用再排。这次没有改动任务。'],
    ['en', 'Yes', "It's already scheduled, and I've deleted the meeting.", "It was already scheduled earlier, so there's nothing to redo. No tasks were changed this time."],
  ] as const)('早就排好了、又说一次行，纠正以后还说别的也办好了（%s）：说明早就排好、这次没有改动', async (language, yes, claim, truth) => {
    await say('开始练俯卧撑', [previewIt(), sayIt]);
    await say('行', [scheduleIt, sayIt]);
    expect(await say(yes, [scheduleIt, reply(claim), reply(claim)], language)).toBe(truth);
  });

  it('一份早就排好了、另一份还没排，纠正以后还说都排好了：不说成早就排好了', async () => {
    const both = [scheduleIt, call('schedule_plan', { plan_id: 'plan-expression-12w' })];
    await install('plan-expression-12w');
    await say('开始练俯卧撑', [previewIt(), sayIt]);
    await say('行', [scheduleIt, sayIt]);
    expect(await say('都行', [...both, reply('都排好了'), reply('都排好了')])).toBe(honestFailureText('zh'));

    // 另一份给看过、秘书这一轮没有去排
    await say('表达力也开始练', [call('preview_plan', { plan_id: 'plan-expression-12w' }), sayIt]);
    expect(await say('都行', [scheduleIt, reply('都排好了'), reply('都排好了')])).toBe(honestFailureText('zh'));
  });

  it('给看的时候出了错：聊天不断，秘书的话照常发出', async () => {
    vi.spyOn(moduleRef.get(TaskPlanService), 'look').mockRejectedValueOnce(new Error('断开了'));
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    expect(await say('开始练俯卧撑', [previewIt(), reply('刚才没查到，你再说一遍。')])).toBe('刚才没查到，你再说一遍。');
  });

  describe('在复盘页', () => {
    const REVIEW: ChatContextRequest = { type: 'review', period: '2026-12' };

    it('早就排好了、又说一次行：说已经改好了是实话，原样发出；别的目标没改却说取消了，照样拦下', async () => {
      await say('开始练俯卧撑', [previewIt(), sayIt]);
      await say('行', [scheduleIt, sayIt]);
      expect(await say('行', [scheduleIt, reply('已经改好了')], 'zh', REVIEW)).toBe('已经改好了');
      expect(await say('行', [scheduleIt, reply('已经改好了，读书取消了'), reply('已经改好了')], 'zh', REVIEW)).toBe('已经改好了');
    });

    it('给看过、纠正以后还说排好了：说明还没有改动，再发给看时写好的那句，不列这个月目标的结果', async () => {
      await seedTask(ds!, me, { level: 2, title: '读完 2 本书', period_start: '2026-12-01', period_end: '2026-12-31', start_time: null, end_time: null });
      expect(await say('开始练俯卧撑', [previewIt(), reply('排好了'), reply('都排好了')], 'zh', REVIEW)).toBe(`这次还没有改动任何任务。\n${SAY}`);
    });

    it('上一轮给看过、说行却没去排：先列目标现在记着的结果，再说明还没有排', async () => {
      await seedTask(ds!, me, { level: 2, title: '读完 2 本书', period_start: '2026-12-01', period_end: '2026-12-31', start_time: null, end_time: null });
      await say('开始练俯卧撑', [previewIt(), sayIt]);
      expect(await say('行', [reply('给你安排上了'), reply('给你安排上了')], 'zh', REVIEW)).toBe(`这次没有改动任务，12 月的目标也都还没有结果。要记什么，再跟我说一声。\n${STILL_WAITING}`);
    });

    it('上一轮给看过，这一句说的是目标的结果、秘书没记却说记下了：只列目标现在记着的结果，不提练习', async () => {
      await seedTask(ds!, me, { level: 2, title: '读完 2 本书', period_start: '2026-12-01', period_end: '2026-12-31', start_time: null, end_time: null });
      await say('开始练俯卧撑', [previewIt(), sayIt]);
      expect(await say('读书没做到', [reply('记下了'), reply('记下了')], 'zh', REVIEW)).toBe('这次没有改动任务，12 月的目标也都还没有结果。要记什么，再跟我说一声。');
    });

    it('同一句里还说了目标的结果，秘书没记、纠正以后还说记下了：先列现在记着的结果，再发给看时写好的那句', async () => {
      await seedTask(ds!, me, { level: 2, title: '读完 2 本书', period_start: '2026-12-01', period_end: '2026-12-31', start_time: null, end_time: null });
      const claim = reply('读书记下了。俯卧撑这样排可以吗？');
      expect(await say('读书没做到。俯卧撑开始练吧', [previewIt(), claim, claim], 'zh', REVIEW)).toBe(`这次没有改动任务，12 月的目标也都还没有结果。要记什么，再跟我说一声。\n这次还没有改动任何任务。\n${SAY}`);
    });
  });

  it('查了日程、没排成却说排好了：同样拦下', async () => {
    const text = await say('行', [call('query_tasks'), scheduleIt, reply('排好了，第一次今晚 19:30'), reply('我先给你看看怎么排。')]);
    expect(text).toBe('我先给你看看怎么排。');
  });

  it('英文：给看过就说 "It\'s scheduled."、什么都没调就这么说，都拦下；纠正提示是英文', async () => {
    const ask = 'Start with "打基础" on Mon, Wed and Fri at 19:30. Does this work?';
    expect(await say('Start push-ups', [previewIt(), reply("It's scheduled. The first one is tonight."), reply(ask)], 'en')).toBe(ask);
    expect(lastMessages[2]).toContain(planCorrectionHint('en'));

    expect(await say('Start push-ups', [previewIt(), reply("It's scheduled for tonight at 19:30."), reply(ask)], 'en')).toBe(ask);

    expect(await say('Start push-ups', [reply("Let me know if you want changes, it's scheduled."), reply(ask)], 'en')).toBe(ask);

    expect(await say('Start push-ups', [reply("It's scheduled."), reply(ask)], 'en')).toBe(ask);
    expect(lastMessages[1]).toContain(planCorrectionHint('en'));

    const invite = "Give me a time and it's scheduled!";
    expect(await say('Schedule lunch', [reply(invite)], 'en')).toBe(invite);
  });

  it('Scenario 撤掉刚排好的计划：目标和 13 条练习都没有了；看过的那份又能用', async () => {
    await say('开始练俯卧撑', [previewIt(), sayIt]);
    await say('行', [scheduleIt, sayIt]);
    expect(await tasks()).toHaveLength(14);

    await say('撤销刚才的修改', [call('undo_last_change'), reply('撤销好了')]);

    expect(await tasks()).toEqual([]);
    expect(await say('还是排吧', [scheduleIt, sayIt])).toContain('排好了');
  });

  it('同一轮里刚排好就撤销：不去撤更早的那批，练习一条没变，请用户再说一次；下一轮说了就能撤', async () => {
    await say('开始练俯卧撑', [previewIt(), sayIt]);
    await say('行', [scheduleIt, sayIt]);
    const before = await tasks();
    await say('改到早上七点', [previewIt({ time: '07:00' }), sayIt]);

    await say('行，撤销刚才的', [scheduleIt, call('undo_last_change'), reply('改好了。要撤销的话再说一声。')]);

    expect(lastMessages[2]).toMatch(/"error":".*请用户再说一次/);
    expect((await tasks()).slice(1).map((t) => t.startTime)).toEqual(Array(12).fill('07:00:00'));
    expect(await ds!.query('SELECT undone_at FROM task_undo_batches')).toEqual([{ undone_at: null }, { undone_at: null }]);

    await say('撤销刚才的修改', [call('undo_last_change'), reply('撤销好了')]);
    expect(await tasks()).toEqual(before);
  });

  it('Scenario 不练了：删掉目标，没做的练习一起没了，做完的还在', async () => {
    await say('开始练俯卧撑', [previewIt(), sayIt]);
    await say('行', [scheduleIt, sayIt]);
    const [goal, ...practices] = await tasks();
    await ds!.query('UPDATE tasks SET status = 2 WHERE id = ANY($1)', [practices.slice(0, 5).map((t) => t.id)]);

    await say('俯卧撑不练了', [call('delete_task', { task_id: goal.id }), reply('好，删掉了')]);

    expect((await tasks()).map((t) => t.id)).toEqual(practices.slice(0, 5).map((t) => t.id));
  });

  describe('官方方案', () => {
    const plan_id = 'plan-expression-12w';
    beforeEach(() => install(plan_id));

    it('Scenario 按方案建目标；Scenario 备注里有做法和来源', async () => {
      await say('今年想锻炼一下表达能力', [call('preview_plan', { plan_id, start_stage: 1 }), sayIt]);
      await say('行', [call('schedule_plan', { plan_id }), sayIt]);

      const [goal, first] = await tasks();
      expect(goal).toMatchObject({ level: 2, title: '表达力 12 周', planId: plan_id, planStartStage: 1, planStartedOn: '2026-12-30', periodEnd: '2027-03-23' });
      expect(first).toMatchObject({ title: '朗读3分钟并录音', estimatedDurationMin: 20 });
      const lines = first.description.split('\n');
      expect(lines[0]).toMatch(/^先做 3 分钟腹式呼吸/);
      expect(first.description).toContain('https://www.ted.com/talks/julian_treasure_how_to_speak_so_that_people_want_to_listen');
      expect(lines[lines.length - 1]).toBe('来源：《表达力 12 周》· 开口与声音');
    });

    it('Scenario 换了语言，聊天里照常按方案拆：说的话是英文，任务是方案的原文', async () => {
      await ds!.query(`UPDATE users SET language = 'en' WHERE id = $1`, [me]);
      expect(await say('I want to speak better', [call('preview_plan', { plan_id }), sayIt], 'en')).toMatch(/^Start with "开口与声音": .* Does this work\?$/);
      expect(await say('Yes', [call('schedule_plan', { plan_id }), sayIt], 'en')).toBe("You're all set. The first one is tonight at 19:30.\n· 朗读3分钟并录音 · 19:30-19:50");
    });
  });

  describe('别的工具', () => {
    const subTasks = [{ title: '热身', date: '2026-12-31' }];
    const startPushups = async () => {
      await say('开始练俯卧撑', [previewIt(), sayIt]);
      await say('行', [scheduleIt, sayIt]);
      return (await tasks())[0].id;
    };

    it('Scenario 照计划排的目标不能再拆：不建任何任务，让秘书改用 preview_plan', async () => {
      const goal = await startPushups();
      await say('俯卧撑多安排几次', [call('decompose_task', { parent_task_id: goal, sub_tasks: subTasks }), reply('我给你看看怎么排。')]);
      expect(lastMessages[1]).toMatch(/"error":".*preview_plan/);
      expect(await tasks()).toHaveLength(14);
    });

    it('计划卸载了、或者目标没记说好的日子：照普通目标拆', async () => {
      const goal = await startPushups();
      await uninstall('pushups');
      await say('俯卧撑多安排几次', [call('decompose_task', { parent_task_id: goal, sub_tasks: subTasks }), reply('排好了')]);
      expect((await tasks()).pop()).toMatchObject({ title: '热身', parentId: goal, planPractice: null });

      await install('pushups');
      await ds!.query('UPDATE tasks SET plan_schedule = NULL WHERE id = $1', [goal]);
      await say('再来一次', [call('decompose_task', { parent_task_id: goal, sub_tasks: [{ title: '拉伸', date: '2026-12-31' }] }), reply('排好了')]);
      expect((await tasks()).pop()).toMatchObject({ title: '拉伸', parentId: goal });
    });

    it('Scenario 子任务超过 30 条：一条都不建', async () => {
      await say('今年健身', [call('create_task', { level: 1, title: '健身', period_start: '2026-12-30', period_end: '2027-12-29' }), reply('建好了')]);
      const [goal] = await tasks();
      const sub_tasks = Array.from({ length: 31 }, (_, i) => ({ title: `第 ${i} 次`, date: '2026-12-31' }));
      await say('拆一下', [call('decompose_task', { parent_task_id: goal.id, sub_tasks }), reply('太多了，我分几次来。')]);
      expect(lastMessages[1]).toBe('{"error":"子任务不能超过 30 条"}');
      expect(await tasks()).toHaveLength(1);
    });

    it('Scenario 用户不用计划：秘书自己拆，目标上不记计划，模型硬写上编号也不记', async () => {
      await say('不用方案，你直接帮我排', [
        call('create_task', { level: 2, title: '练表达', period_start: '2026-12-30', period_end: '2027-01-29', plan_id: 'pushups', plan_start_stage: 1 }), reply('建好了'),
      ]);
      expect(await tasks()).toMatchObject([{ title: '练表达', planId: null, planStartStage: null, planSchedule: null }]);
    });
  });

  describe('交给模型的东西', () => {
    it('Scenario 没装计划就没有这两个工具：工具列表和以前一样，纠正提示也不提', async () => {
      await uninstall('pushups');
      await say('帮我排一下', [reply('排好了'), reply('要排什么？')]);
      expect(offered.map((tool) => tool.name)).toEqual(BASE_TOOLS);
      expect(lastMessages[1]).not.toContain('schedule_plan');
    });

    it('装着计划：两个工具排在固定工具后面、插件能力前面；计划的内容不在提示词和工具说明里', async () => {
      await install('plan-expression-12w');
      await say('你好', [reply('你好')]);
      expect(offered.map((tool) => tool.name)).toEqual([...BASE_TOOLS, 'preview_plan', 'schedule_plan', 'plugin_pushups__view_plan', 'plugin_plan_expression_12w__view_plan']);
      for (const tool of offered.slice(8, 10)) expect(tool.description).toContain('\npushups：俯卧撑（用户会说"开始练俯卧撑"）\nplan-expression-12w：表达力 12 周');
      expect(systemPrompt + offered.map((tool) => tool.description).join()).not.toMatch(/打基础|跪姿|要慢|练成了|开口与声音|朗读3分钟/);
    });

    it('全程的日志里没有计划的文字，也没有用户说的话；存库出错时也一样', async () => {
      const logged: string[] = [];
      for (const level of ['log', 'warn', 'error', 'debug'] as const) {
        vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => { logged.push(args.map(String).join(' ')); });
      }
      await say('开始练俯卧撑', [call('preview_plan', { plan_id: 'pushups', days: ['跪姿那天'] }), previewIt(), reply('俯卧撑排好了'), reply(SAY)]);
      await ds!.query(`ALTER TABLE tasks ADD CONSTRAINT probe CHECK (title <> '跪姿俯卧撑')`);
      try {
        await say('行', [scheduleIt, reply('这次没排成。')]);
      } finally {
        await ds!.query('ALTER TABLE tasks DROP CONSTRAINT probe');
      }

      expect(await tasks()).toEqual([]);
      // 一条是被守卫拦下，一条是写库失败；参数写错的回模型一句，不记日志
      expect(logged).toHaveLength(2);
      expect(logged.join('\n')).not.toMatch(/俯卧撑|打基础|跪姿|要慢|开始练|行/);
    });
  });
});
