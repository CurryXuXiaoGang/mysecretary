import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { convertToOpenAITool } from '@langchain/core/utils/function_calling';
import { DataSource } from 'typeorm';
import { testAnalytics } from '../analytics/testing/analytics-stub';
import { continueGoal } from '../batch-compute/plan-continue';
import { addDays, weekdayOf } from '../common/clock.util';
import { dateToCN } from '../common/date.util';
import type { Language } from '../i18n/language';
import type { GoalPlanPractice, GoalPlanStage } from '../plugins/goal-plans/plan-file';
import { dailyHours, endByUser } from '../plugins/goal-plans/plan-schedule';
import type { PracticePlan } from '../plugins/goal-plans/practice-plan';
import type { PlanPreview, PluginCardRecord } from '../plugins/plugin-output';
import { toPracticePlan } from '../plugins/recipes/recipe-plan';
import { previewScenes } from '../plugins/recipes/recipe-preview';
import type { RecipeScene } from '../plugins/recipes/recipe-preview';
import { PUSHUPS as PUSHUPS_PLUGIN } from '../plugins/testing/pushups';
import { Task } from '../tasks/entities/task.entity';
import { TaskUndoBatch } from '../tasks/entities/task-undo-batch.entity';
import { TaskUndoOperation } from '../tasks/entities/task-undo-operation.entity';
import { TaskPlanService } from '../tasks/task-plan.service';
import { TaskUndoService } from '../tasks/task-undo.service';
import { seedUser } from '../tasks/testing/task-seeds';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { buildPlanTools } from './plan-tools';
import { formatTaskCards } from './task-cards';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, TaskUndoBatch, TaskUndoOperation]);

const practice = (title: string, timesPerWeek = 3, minutes = 20): GoalPlanPractice => ({ code: title, title, minutes, timesPerWeek, howTo: `${title}要慢` });
const stage = (name: string, ...practices: GoalPlanPractice[]): GoalPlanStage => ({ name, weeks: 4, outcome: `${name}练成了`, practices, links: [] });
const PUSHUPS: PracticePlan = {
  id: 'u-pushups1', language: 'zh', name: '俯卧撑', start: '开始练俯卧撑',
  stages: [stage('打基础', practice('跪姿俯卧撑')), stage('上强度', practice('标准俯卧撑')), stage('冲目标', practice('递增组'))],
};
const withStages = (...stages: GoalPlanStage[]): PracticePlan => ({ ...PUSHUPS, stages });
const OFFICIAL: PracticePlan = { ...PUSHUPS, id: 'plan-expression-12w', name: '表达力 12 周', start: undefined };

const HOURS = { sleepStartTime: '23:00:00', sleepEndTime: '07:00:00', workStartTime: '09:00:00', workEndTime: '18:00:00' };
const SAY = '从"打基础"开始：跪姿俯卧撑，周一、周三、周五 19:30，每次 20 分钟。先排 30 天，共 13 次。这样排可以吗？';

describe.skipIf(!ds)('照练习计划排的两个工具', () => {
  const undo = new TaskUndoService(ds!);
  const plans = new TaskPlanService(ds!, undo, testAnalytics());
  let user: User;
  let now: Date;
  /** 假的 lastPreview：每份计划最后给看过的那一份 */
  let stored: Map<string, { messageId: string; plan: PlanPreview }>;
  let seq: number;

  // 北京时间
  const at = (time: string) => { now = new Date(`${time}:00+08:00`); };

  beforeEach(async () => {
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
    user = { id: await seedUser(ds!), timezone: 'Asia/Shanghai', language: 'zh', ...HOURS } as User;
    stored = new Map();
    seq = 100;
    at('2026-12-30T14:00'); // 星期三
  });
  afterAll(async () => { await destroyTestDataSource(ds); });

  /** 聊天里的一轮。save 是回复存好以后，下一轮才查得到这一轮的卡片 */
  const turn = (plan = PUSHUPS, language: Language = 'zh', installed = [plan]) => {
    const cards: PluginCardRecord[] = [];
    const tools = buildPlanTools(user, installed, language, cards, { userId: user.id, batchKey: `turn-${++seq}` }, {
      plans, now: () => now, lastPreview: async (userId, planId) => (userId === user.id && stored.get(planId)) || null,
    });
    const call = async (name: 'preview_plan' | 'schedule_plan', args: Record<string, unknown> = {}) =>
      JSON.parse(await (tools.find((t) => t.name === name) as any).invoke({ plan_id: plan.id, ...args }));
    const save = () => {
      const messageId = String(++seq);
      for (const card of cards) if (card.plan) stored.set(card.pluginId, { messageId, plan: JSON.parse(JSON.stringify(card.plan)) });
      return messageId;
    };
    return { cards, call, save };
  };
  /** 一轮里只给看；lines 是卡片上的每一行 */
  const preview = async (args: Record<string, unknown> = {}, plan = PUSHUPS, language: Language = 'zh') => {
    const { cards, call, save } = turn(plan, language);
    const result = await call('preview_plan', args);
    const lines = cards.flatMap(({ card }) => card.blocks.flatMap((b) => ('text' in b ? b.text.split('\n') : [])));
    return { result, cards, lines, messageId: save() };
  };
  /** 用户说行的那一轮 */
  const agree = (plan = PUSHUPS, language: Language = 'zh') => turn(plan, language).call('schedule_plan');

  const all = () => ds!.getRepository(Task).find({ order: { id: 'ASC' } });
  const goals = async () => (await all()).filter((t) => t.level === 2);
  const practices = async () => (await all()).filter((t) => t.planPractice).sort((a, b) => a.periodStart.localeCompare(b.periodStart));
  const when = (t: Task) => `${t.periodStart} ${t.startTime!.slice(0, 5)}-${t.endTime!.slice(0, 5)}`;
  const batches = async () => (await ds!.query('SELECT count(*)::int AS n FROM task_undo_batches'))[0].n;
  const seed = (fields: Partial<Task>): Promise<Task> =>
    ds!.getRepository(Task).save({ userId: user.id, level: 4, title: '聚餐', periodStart: '2027-01-06', periodEnd: '2027-01-06', source: 1, status: 1, ...fields });
  const busy = (date: string, startTime: string, endTime: string) => seed({ periodStart: date, periodEnd: date, startTime, endTime });
  /** 每天这个时段都有事，够看 60 天的 */
  const busyEveryDay = (startTime: string, endTime: string) =>
    Promise.all(Array.from({ length: 60 }, (_, i) => busy(addDays('2026-12-30', i), startTime, endTime)));

  /** 正在练：看过、说了行 */
  const startOn = async (time: string, args: Record<string, unknown> = {}, plan = PUSHUPS) => {
    at(time);
    await preview(args, plan);
    return agree(plan);
  };
  /** 夜里两点接着排，窗口到今天起第 30 天 */
  const night = async (date: string) => {
    at(`${date}T02:00`);
    await continueGoal((await goals())[0], PUSHUPS, user, addDays(date, 30), plans, now);
  };
  const doneBefore = (date: string) =>
    ds!.query('UPDATE tasks SET status = 2 WHERE plan_practice IS NOT NULL AND period_start < $1', [date]);

  describe('交给模型的说明', () => {
    const described = (list: PracticePlan[], language: Language = 'zh') =>
      buildPlanTools(user, list, language, [], { userId: user.id, batchKey: 'x' }, { plans, now: () => now, lastPreview: async () => null })
        .map((tool) => convertToOpenAITool(tool as never).function);

    it('Scenario 没装计划就没有这两个工具', () => {
      expect(described([])).toEqual([]);
    });

    it('两个工具的说明里每份计划一行：编号、名字、开始时说的那句；官方方案没有那句。编号只能选装着的', () => {
      const tools = described([PUSHUPS, OFFICIAL]);
      expect(tools.map((f) => f.name)).toEqual(['preview_plan', 'schedule_plan']);
      for (const { description, parameters } of tools) {
        expect(description!.split('\n').slice(-2)).toEqual(['u-pushups1：俯卧撑（用户会说"开始练俯卧撑"）', 'plan-expression-12w：表达力 12 周']);
        expect((parameters as any).properties.plan_id.enum).toEqual(['u-pushups1', 'plan-expression-12w']);
      }
    });

    it('计划的内容一个字都没有：段名、练习、怎么练、练到什么程度，也没有一共几段', () => {
      const text = JSON.stringify(described([PUSHUPS]));
      expect(text).not.toMatch(/打基础|上强度|冲目标|跪姿|标准俯卧撑|递增组|要慢|练成了|分钟/);
      expect(text).toBe(JSON.stringify(described([withStages(PUSHUPS.stages[0])])));
    });

    it('日子、时间、从哪天、从第几段都可以不带，说明里写明用户说了才带', () => {
      const { properties, required } = described([PUSHUPS])[0].parameters as any;
      expect(required).toEqual(['plan_id']);
      for (const name of ['days', 'time', 'start_date', 'start_stage']) expect(properties[name].description, name).toMatch(/用户说了.*才带.*没说不要自己填/);
      expect(properties.days).toMatchObject({ type: 'array', items: { type: 'integer', minimum: 1, maximum: 7 } });
      expect(properties.time).toMatchObject({ type: 'string', pattern: expect.any(String) });
      expect([properties.start_date.type, properties.start_stage.type]).toEqual(['string', 'integer']);
      expect(Object.keys((described([PUSHUPS])[1].parameters as any).properties)).toEqual(['plan_id']);
    });

    it('给看的说明里写明前面几句里说过的也算，中英文各一处：要先问问题的计划，用户第一句说的日子和时间，这时还没有卡片可照', () => {
      const text = (language: Language) => JSON.stringify(described([PUSHUPS], language)[0]);
      expect(text('zh').match(/前面几句里说过的也算/g)).toHaveLength(1);
      expect(text('en').match(/earlier in the chat/g)).toHaveLength(1);
    });

    it('给看的说明里写明：练什么、要多练的这里改不了，请用户去插件里改，少练几天、提早结束的能改；正在练的什么都不带就是照现在说好的重新排。中英文都有', () => {
      const text = (language: Language) => described([PUSHUPS], language)[0].description!;
      expect(text('zh')).toMatch(/要多练几次、多练几周，这里改不了，也不要用别的工具一条条改任务.*请用户去这个插件里改，改完再用它重新排.*少练几天的.*用 days 带上.*提早结束的，用 update_task 改那个目标的最后一天/);
      expect(text('zh')).toMatch(/正在练的什么都不带，是照现在说好的重新排.*再看一眼刚才那份.*带上/);
      expect(text('en')).toMatch(/more weeks can't be changed here, and don't edit tasks one by one with other tools.*ask the user to edit the plugin, then reschedule.*fewer days.*pass days.*end earlier, change the goal's end date with update_task/);
      expect(text('en')).toMatch(/already under way, passing nothing reschedules it with the days and time already agreed.*to show the last one again, pass its days and time/);
    });

    it('英文说明里没有汉字', () => {
      const text = JSON.stringify(described([{ ...PUSHUPS, language: 'en', name: 'Push-ups', start: 'Start push-ups' }], 'en'));
      expect(text).toContain('u-pushups1: Push-ups (the user will say \\"Start push-ups\\")');
      expect(text).not.toMatch(/[一-鿿]/);
    });
  });

  // 新建插件的最后一步把日程当作空的；这里一条任务都没有，两边就该一模一样
  describe('和新建插件最后一步画的一样', () => {
    const plan = toPracticePlan('u-pushups1', PUSHUPS_PLUGIN);

    it.each([
      ['zh', '白天', '2026-12-30T14:00'], ['zh', '晚上九点，今天的已经过了', '2026-12-30T21:00'],
      ['en', '白天', '2026-12-30T14:00'], ['en', '晚上九点，今天的已经过了', '2026-12-30T21:00'],
    ] as const)('%s，%s：给看的那句话和卡片，说行以后那句话和下面那行任务', async (language, _, time) => {
      at(time);
      const [scene] = (await previewScenes(PUSHUPS_PLUGIN, { userId: user.id, timezone: user.timezone, language, now }, dailyHours(user))) as [Extract<RecipeScene, { type: 'plan' }>];

      const { result, cards } = await preview({}, plan, language);
      expect({ say: scene.reply, card: scene.card }).toEqual({ say: result.say, card: cards[0].card });

      const done = await agree(plan, language);
      const first = await ds!.getRepository(Task).findOneByOrFail({ id: done.id });
      expect(scene.done).toBe(done.say);
      expect(`\n· ${scene.task.title} · ${scene.task.time}`).toBe(formatTaskCards([first], dateToCN(now, user.timezone), language));
    });
  });

  describe('先给看怎么排，说行才排进日程', () => {
    it('Scenario 开始练俯卧撑：一句话和卡片，不建任何任务', async () => {
      const { result, cards, lines } = await preview();

      expect(result).toEqual({ say: SAY, card: '怎么排的卡片已经显示在回复下面', next: '用户同意以后调用 schedule_plan；还没同意不要说排好了' });
      expect(cards).toMatchObject([{ pluginId: 'u-pushups1', pluginName: '俯卧撑', card: { title: '俯卧撑' } }]);
      expect(lines).toEqual(['周一、周三、周五 19:30，每次 20 分钟', '从第 1 段"打基础"开始', '先排 30 天：13 次，第一次是今天', '一共 12 周，到 2027年3月23日']);
      expect(cards[0].plan).toEqual({
        days: [1, 3, 5], byUser: false, time: '19:30', startStage: 1, startDate: null, kind: 'start', first: '2026-12-30', moved: [], digest: expect.stringMatching(/^[0-9a-f]{16}$/),
      });
      expect(await all()).toEqual([]);
    });

    it('Scenario 说行才建：一个目标和 13 条练习，都是周一三五 19:30-19:50', async () => {
      await preview();
      const result = await agree();

      const rows = await practices();
      expect(result).toEqual({ done: true, id: rows[0].id, count: 13, say: '排好了，第一次是今晚 19:30。' });
      expect(await goals()).toHaveLength(1);
      expect(rows).toHaveLength(13);
      expect([rows[0].periodStart, rows[12].periodStart]).toEqual(['2026-12-30', '2027-01-27']);
      expect(new Set(rows.map((r) => weekdayOf(r.periodStart)))).toEqual(new Set([1, 3, 5]));
      expect(new Set(rows.map((r) => when(r).slice(11)))).toEqual(new Set(['19:30-19:50']));
      expect(await batches()).toBe(1);
    });

    it('Scenario 没看过不让建', async () => {
      expect((await agree()).error).toContain('先用 preview_plan 给他看');
      expect(await all()).toEqual([]);
    });

    it('Scenario 两份一起开始：一条回复里给看了两份，不排在同一个钟点；用户都同意，两份都排得进去，和看过的一样', async () => {
      const both = [PUSHUPS, OFFICIAL];
      const shown = turn(PUSHUPS, 'zh', both);
      for (const { id } of both) await shown.call('preview_plan', { plan_id: id });
      expect(shown.cards.map((c) => [c.pluginId, c.plan!.time])).toEqual([['u-pushups1', '19:30'], ['plan-expression-12w', '20:00']]);
      shown.save();

      const { call } = turn(PUSHUPS, 'zh', both);
      for (const { id } of both) {
        const result = await call('schedule_plan', { plan_id: id });
        expect(result, id).toMatchObject({ done: true, count: 13 });
        expect(result, id).not.toHaveProperty('changed');
      }
      expect((await goals()).map((g) => g.planId)).toEqual(both.map((p) => p.id));
      expect(await practices()).toHaveLength(26);
    });

    it('一份给看成了、同一轮里又改没改成：卡片还是给看成的那张，另一份照样避开它', async () => {
      const { cards, call } = turn(PUSHUPS, 'zh', [PUSHUPS, OFFICIAL]);
      await call('preview_plan');
      expect((await call('preview_plan', { time: '23:50' })).error).toBeTruthy();
      await call('preview_plan', { plan_id: OFFICIAL.id });
      expect(cards.map((c) => c.plan!.time)).toEqual(['19:30', '20:00']);
    });

    it('同一轮里刚给看就要排：不行，让秘书等用户回话；下一轮用户说行就可以', async () => {
      const { call, save } = turn();
      await call('preview_plan');
      expect((await call('schedule_plan')).error).toContain('还没等他回话');
      expect(await all()).toEqual([]);
      save();
      expect((await agree()).done).toBe(true);
    });

    it('以前看过一份，这一轮又给看了一份：同样要等用户回话，不照以前那份排', async () => {
      await preview();
      const { call } = turn();
      await call('preview_plan', { time: '07:00' });
      expect((await call('schedule_plan')).error).toContain('还没等他回话');
      expect(await all()).toEqual([]);
    });

    it.each([
      ['放不下', { time: '23:50' }], ['日期太晚', { start_date: '2027-03-01' }], ['没有这一段', { start_stage: 9 }],
      ['日子写成了字', { days: '二四六' }], ['没有星期零', { days: [0, 2] }], ['时间写成了字', { time: '早上七点' }], ['段数不是整数', { start_stage: '二' }],
    ])('这一轮想给看新的、没给成（%s）：也不能照以前看过的那份排；下一轮用户说就照原来的，可以', async (_, args) => {
      await preview();
      const { call } = turn();
      expect((await call('preview_plan', args)).error).toBeTruthy();
      expect((await call('schedule_plan')).error).toContain('还没等他回话');
      expect(await all()).toEqual([]);
      expect((await agree()).done).toBe(true);
    });

    it('Scenario 行，不过改成早上七点：这一轮先排好了的，就不再给看新的，没有卡片，排的还是看过的那份', async () => {
      await preview();
      const { cards, call } = turn();
      expect((await call('schedule_plan')).done).toBe(true);
      const before = await all();

      expect(await call('preview_plan', { time: '07:00' })).toEqual({ error: expect.stringMatching(/这一轮刚照他看过的排好.*还没有改.*请他再说一次/) });

      expect(cards).toEqual([]);
      expect(await all()).toEqual(before);
      expect((await preview({ time: '07:00' })).result.say).toMatch(/^改成周一、周三、周五 07:00/);
    });

    it('同一轮的先后只管同一份计划：一份排好了、一份给看过，另一份照样能给看、能排', async () => {
      const both = [PUSHUPS, OFFICIAL], other = { plan_id: OFFICIAL.id };
      await preview();
      await preview({}, OFFICIAL);
      const first = turn(PUSHUPS, 'zh', both);
      expect((await first.call('schedule_plan')).done).toBe(true);
      expect((await first.call('preview_plan', { ...other, time: '21:00' })).say).toContain('21:00');
      first.save();

      const second = turn(PUSHUPS, 'zh', both);
      expect((await second.call('preview_plan', { time: '07:00' })).say).toContain('07:00');
      expect((await second.call('schedule_plan', other)).done).toBe(true);
    });

    it('同一轮里又看了一遍：回复下面只留最后那张', async () => {
      const { cards, call } = turn();
      await call('preview_plan');
      await call('preview_plan', { time: '07:00' });
      expect(cards.map((c) => c.plan!.time)).toEqual(['07:00']);
    });

    it('一条回复已经有 3 张卡片：卡片上的字交给秘书写进回复，没有存下，请用户再说一次；这一轮、下一轮都排不了', async () => {
      const { cards, call, save } = turn();
      cards.push(...['a', 'b', 'c'].map((pluginId) => ({ pluginId, pluginName: pluginId, card: { blocks: [] } })));
      const result = await call('preview_plan');

      expect(result.say).toBe(SAY);
      expect(result.card).toBe('周一、周三、周五 19:30，每次 20 分钟\n从第 1 段"打基础"开始\n先排 30 天：13 次，第一次是今天\n一共 12 周，到 2027年3月23日');
      expect(result.next).toMatch(/没有显示.*没有存下.*请用户再说一次/);
      expect(cards.map((c) => c.pluginId)).toEqual(['a', 'b', 'c']);
      expect((await call('schedule_plan')).error).toContain('还没等他回话');
      save();
      expect((await agree()).error).toContain('preview_plan');
      expect(await all()).toEqual([]);
    });

    it('Scenario 看过以后改了计划：说行也不排，照新的再给看一遍', async () => {
      await preview();
      const edited = withStages(stage('打基础', practice('跪姿俯卧撑', 5, 60)), ...PUSHUPS.stages.slice(1));

      expect((await agree(edited)).error).toMatch(/看过以后计划改了.*先用 preview_plan 给他看/);
      expect(await all()).toEqual([]);

      expect((await preview({}, edited)).result.say).toBe('从"打基础"开始：跪姿俯卧撑，工作日 19:30，每次 60 分钟。先排 30 天，共 21 次。这样排可以吗？');
      expect((await agree(edited)).count).toBe(21);
    });

    describe('看过以后改了计划里的哪一样', () => {
      const [first, second, third] = PUSHUPS.stages, [only] = first.practices;
      it.each([
        ['一周几次', { ...first, practices: [{ ...only, timesPerWeek: 4 }] }], ['每次几分钟', { ...first, practices: [{ ...only, minutes: 25 }] }],
        ['练什么', { ...first, practices: [{ ...only, title: '上斜俯卧撑' }] }], ['怎么练', { ...first, practices: [{ ...only, howTo: '' }] }], ['练几周', { ...first, weeks: 5 }],
      ])('%s：都算没看过', async (_, changed) => {
        await preview();
        expect((await agree(withStages(changed, second, third))).error).toContain('先用 preview_plan 给他看');
        expect(await all()).toEqual([]);
      });

      it('后面一段的也算；起步那一段之前的不算', async () => {
        const harder = { ...second, weeks: 6 };
        await preview();
        expect((await agree(withStages(first, harder, third))).error).toContain('先用 preview_plan 给他看');
        await preview({ start_stage: 3 });
        expect((await agree(withStages(first, harder, third))).done).toBe(true);
      });
    });

    it('照着排过的不能再用：用户又说一次行，什么都不改，告诉秘书早就排好了', async () => {
      await preview();
      await agree();
      const before = await all();

      const result = await agree();
      expect(result).toEqual({ error: expect.stringMatching(/已经照他看过的那份排好了.*不用再排/), already: true });
      expect(result.error).not.toContain('没看过');

      expect(await all()).toEqual(before);
      expect(await batches()).toBe(1);
    });

    it('照着排过、目标后来做完了：那一份也算用过', async () => {
      await preview();
      await agree();
      await ds!.query('UPDATE tasks SET status = 2 WHERE level = 2');
      const before = await all();

      expect((await agree()).already).toBe(true);

      expect(await all()).toEqual(before);
    });

    it.each([['取消了', 3], ['没做到', 4]])('照着排过、目标后来%s：练习已经没了，不说早就排好了，也不照旧的那份排，先重新给看', async (_, status) => {
      await preview();
      await agree();
      await ds!.query('UPDATE tasks SET status = $1 WHERE level = 2', [status]);
      const before = await all();

      const refused = await agree();
      expect(refused.error).toContain('用户最近没看过怎么排');
      expect(refused).not.toHaveProperty('already');
      expect(await all()).toEqual(before);

      await preview();
      expect((await agree()).done).toBe(true);
    });

    it('两台设备同时说行：只排一次，撤销记录只有一批，另一个拿到 error', async () => {
      await preview();
      let both: Promise<Array<Record<string, unknown>>>;

      await ds!.transaction(async (gate) => {
        // 先谁都写不进去，等两个都过了加锁前那道检查、卡在锁上再放开；不然头一个早写完了，碰不上
        await gate.query('LOCK TABLE tasks IN SHARE MODE');
        both = Promise.all([agree(), agree()]);
        await vi.waitFor(async () => {
          expect(await ds!.query(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)).toHaveLength(2);
        }, 10_000);
      });

      const results = await both!;
      expect(results.filter((r) => r.done)).toHaveLength(1);
      expect(results.filter((r) => r.error)).toEqual([{ error: expect.stringContaining('已经照他看过的那份排好了'), already: true }]);
      expect((await all()).map((t) => t.level)).toEqual([2, ...Array(13).fill(4)]);
      expect(await batches()).toBe(1);
    });

    it('撤销以后，看过的那份又能用', async () => {
      await preview();
      await agree();
      await undo.undoLastChange(user.id);
      expect(await all()).toEqual([]);

      expect((await agree()).done).toBe(true);
      expect(await practices()).toHaveLength(13);
    });

    it('Scenario 那天晚上有事：卡片写明那次改到几点，真排也一样；和看过的一样就不多说', async () => {
      await busy('2027-01-06', '19:00', '20:30');
      const { lines } = await preview();
      expect(lines).toContain('1月6日那次改到 20:30，那天已有安排');

      expect(await agree()).not.toHaveProperty('changed');

      const times = (await practices()).map(when);
      expect(times).toContain('2027-01-06 20:30-20:50');
      expect(times.filter((t) => t.endsWith('19:30-19:50'))).toHaveLength(12);
    });

    it('看过以后日程变了：按当时的重新避开，和看的时候不一样的逐条说明，一样的不说', async () => {
      const dinner = await busy('2027-01-06', '19:00', '20:30');
      await busy('2027-01-08', '19:00', '20:30');
      await preview();
      await ds!.query('DELETE FROM tasks WHERE id = $1', [dinner.id]);
      await busy('2027-01-11', '19:00', '23:00');
      await busy('2027-01-13', '19:00', '20:00');

      const { count, changed } = await agree();

      expect(changed).toEqual(['1月11日排不下，这次不排', '1月13日那次改到 20:00，那天已有安排', '1月6日那次不用改了，还是 19:30']);
      expect(count).toBe(12);
      const times = (await practices()).map(when);
      expect(times).toEqual(expect.arrayContaining(['2027-01-06 19:30-19:50', '2027-01-08 20:30-20:50', '2027-01-13 20:00-20:20']));
    });

    it('过了今天的钟点才说行：从下一个说好的日子开始，那天是第 1 天', async () => {
      await preview();
      at('2026-12-30T21:00');
      expect(await agree()).toMatchObject({ say: '排好了，第一次是1月1日 19:30。', changed: ['第一次从今天换到1月1日'] });
      expect(await goals()).toMatchObject([{ planStartedOn: '2027-01-01', periodStart: '2027-01-01', periodEnd: '2027-03-25' }]);
    });

    it('看过以后今晚被占满了：第一次换了一天，也说清楚', async () => {
      await preview();
      await busy('2026-12-30', '19:00', '23:00');
      expect(await agree()).toMatchObject({ say: '排好了，第一次是1月1日 19:30。', changed: ['第一次从今天换到1月1日'] });
    });

    it('编号不是装着的：返回 error，没有卡片，也不去查', async () => {
      const { cards, call } = turn();
      for (const name of ['preview_plan', 'schedule_plan'] as const) expect(await call(name, { plan_id: 'u-other' })).toEqual({ error: '用户没有装这份计划' });
      expect(cards).toEqual([]);
      expect(await all()).toEqual([]);
    });
  });

  describe('哪几天几点由系统算', () => {
    it('Scenario 用户说了日子和时间：照用户说的；没排好序、有重复、少写一个 0 也认', async () => {
      const { result, cards } = await preview({ days: [6, 2, 4, 2], time: '7:00' });
      expect(result.say).toContain('，周二、周四、周六 07:00，');
      expect(cards[0].plan).toMatchObject({ days: [2, 4, 6], byUser: true, time: '07:00' });
      expect((await agree()).say).toBe('排好了，第一次是12月31日 07:00。');
      expect(new Set((await practices()).map((t) => weekdayOf(t.periodStart)))).toEqual(new Set([2, 4, 6]));
    });

    it('没说的参数写成 null 的，和没带一样', async () => {
      expect((await preview({ days: null, time: null, start_date: null, start_stage: null })).result.say).toBe(SAY);
    });

    it('Scenario 今天的钟点已经过了', async () => {
      at('2026-12-30T21:00');
      const { lines } = await preview();
      expect(lines).toContain('先排 30 天：12 次，第一次是1月1日');
      await agree();
      expect(when((await practices())[0])).toBe('2027-01-01 19:30-19:50');
      expect(await goals()).toMatchObject([{ planStartedOn: '2027-01-01' }]);
    });

    it('Scenario 第二段多一次：卡片写明从第几周起加上周六', async () => {
      const plan = withStages(PUSHUPS.stages[0], stage('上强度', practice('标准俯卧撑', 4)));
      expect((await preview({}, plan)).lines).toContain('第 5 周起是周一、周三、周五、周六');
    });

    it('Scenario 用户只有周二、周四有空', async () => {
      const { lines } = await preview({ days: [2, 4] });
      expect(lines).toContain('这份计划每周 3 次，按你说的排 2 次');
      await agree();
      expect(new Set((await practices()).map((t) => weekdayOf(t.periodStart)))).toEqual(new Set([2, 4]));
    });

    it('Scenario 几项练习轮着来', async () => {
      const plan = withStages(stage('场景实战', practice('模拟', 2), practice('回顾', 1)));
      at('2027-01-04T10:00'); // 星期一
      await preview({}, plan);
      await agree(plan);
      expect((await practices()).slice(0, 3).map((t) => t.title)).toEqual(['模拟', '回顾', '模拟']);
    });

    it('Scenario 早上有事不挪到上班时间', async () => {
      await busy('2027-01-06', '07:00', '09:00');
      expect((await preview({ time: '07:00' })).lines).toContain('1月6日那次改到 18:00，那天已有安排');
    });

    it('Scenario 上夜班的人', async () => {
      user = { ...user, workStartTime: '22:00', workEndTime: '06:00', sleepStartTime: '08:00', sleepEndTime: '16:00' } as User;
      expect((await preview()).result.say).toContain('周一、周三、周五 07:30');
    });

    it('Scenario 晚上排满了：写明那天排不下', async () => {
      await busy('2027-01-06', '19:00', '23:00');
      expect((await preview()).lines).toContain('1月6日排不下，这次不排');
    });

    it('没有合适的钟点：让秘书问用户几点，没有卡片；用户说了几点就照他的', async () => {
      user = { ...user, workStartTime: '07:00', workEndTime: '23:00' } as User;
      const { result, cards } = await preview();
      expect(result).toEqual({ ask: '问用户想几点练' });
      expect(cards).toEqual([]);
      expect((await preview({ time: '12:00' })).result.say).toContain('周一、周三、周五 12:00');
    });

    it('从后面一段开始：挑钟点只看要练的那几段，前面练得久的不算', async () => {
      user = { ...user, workEndTime: '21:00' } as User;
      const plan = withStages(stage('打基础', practice('慢跑', 3, 120)), PUSHUPS.stages[1]);
      expect((await preview({}, plan)).result.say).toContain('周一、周三、周五 07:00');
      stored.clear();
      expect((await preview({ start_stage: 2 }, plan)).result.say).toContain('周一、周三、周五 22:30');
    });

    it('30 天里一次都排不下：请用户换个时间，没有卡片；看过以后才排满的，说行也不建', async () => {
      await preview();
      await busyEveryDay('19:00', '23:00');
      const noRoom = { error: '这个时间 30 天里都排不下，请用户换个时间' };

      expect(await agree()).toEqual(noRoom);
      expect(await goals()).toEqual([]);
      expect(await batches()).toBe(0);

      const { result, cards } = await preview({ time: '19:30' });
      expect(result).toEqual(noRoom);
      expect(cards).toEqual([]);
    });

    it('说了从哪天开始：从那天起排 30 天', async () => {
      await preview({ start_date: '2027-01-04' });
      await agree();
      const rows = await practices();
      expect([rows[0].periodStart, rows[rows.length - 1].periodStart]).toEqual(['2027-01-04', '2027-02-01']);
      expect(await goals()).toMatchObject([{ planStartedOn: '2027-01-04', planSchedule: { through: '2027-02-02' } }]);
    });

    it('最晚从第 30 天开始，那之后的安排也避得开', async () => {
      await busy('2027-02-26', '19:00', '20:30');
      expect((await preview({ start_date: '2027-01-28' })).lines).toContain('2月26日那次改到 20:30，那天已有安排');
    });

    it('说好从今天开始、第二天才说行：从今天起排 30 天，不排已经过去的', async () => {
      await preview({ start_date: '2026-12-30' });
      at('2026-12-31T09:00');
      await agree();
      expect((await practices())[0].periodStart).toBe('2027-01-01');
      expect(await goals()).toMatchObject([{ planSchedule: { through: '2027-01-29' } }]);
    });

    it('开始的日子最晚是今天起第 30 天；更晚的、已经过去的、写错的都不行', async () => {
      expect((await preview({ start_date: '2027-01-28' })).cards).toHaveLength(1);
      for (const start_date of ['2027-01-29', '2026-12-29', '2027-02-30', '下周一']) {
        const { result, cards } = await preview({ start_date });
        expect(result, start_date).toEqual({ error: '开始的日子要在 2026-12-30 到 2027-01-28 之间；更晚的，请用户到时候再说' });
        expect(cards, start_date).toEqual([]);
      }
    });

    it('按用户的时区算今天和现在几点', async () => {
      user = { ...user, timezone: 'America/Los_Angeles' } as User;
      at('2026-12-30T14:00'); // 洛杉矶是 12 月 29 日 22:00
      expect((await preview()).lines).toContain('先排 30 天：13 次，第一次是12月30日');
    });
  });

  describe('用户没说的，照最近给看过、还没排的那份', () => {
    it('先说周二四六，看过以后只说改成早上七点：还是周二四六；再说只要周一，还是七点', async () => {
      await preview({ days: [2, 4, 6] });
      const { result, cards } = await preview({ time: '07:00' });
      expect(result.say).toContain('，周二、周四、周六 07:00，');
      expect(cards[0].plan).toMatchObject({ days: [2, 4, 6], byUser: true });
      expect((await preview({ days: [1] })).result.say).toContain('，周一 07:00，');
      await agree();
      expect(new Set((await practices()).map((t) => `${weekdayOf(t.periodStart)} ${t.startTime}`))).toEqual(new Set(['1 07:00:00']));
    });

    it('还没开始时，从哪一段、哪天开始也照那份：问完问题定的第二段，只改时间不会变回第一段', async () => {
      await preview({ start_stage: 2, start_date: '2027-01-04' });
      const { result, lines } = await preview({ time: '07:00' });
      expect(result.say).toMatch(/^从"上强度"开始：标准俯卧撑，周一、周三、周五 07:00，/);
      expect(lines).toContain('先排 30 天：13 次，第一次是1月4日');
      expect((await preview({ start_stage: 1 })).result.say).toMatch(/^从"打基础"开始：/);
    });

    it('照那份要从第三段开始、第三段却已经没有了：说明一共只有几段，不悄悄换成别的段', async () => {
      await preview({ start_stage: 3 });
      expect((await preview({ time: '07:00' }, withStages(...PUSHUPS.stages.slice(0, 2)))).result).toEqual({ error: '这份计划一共只有 2 段' });
    });

    it('日子是系统定的：换了起步的那一段，照那一段的次数重新定', async () => {
      const plan = withStages(PUSHUPS.stages[0], stage('上强度', practice('标准俯卧撑', 5)));
      await preview({}, plan);
      expect((await preview({ start_stage: 2 }, plan)).result.say).toContain('，工作日 19:30，');
    });

    it('正在练的：先说改成周二四六，看过以后又说改到早上七点，两样都改；接着又说只要周二周四、又说从第二段重新开始，没说的都照前一份', async () => {
      await startOn('2026-12-30T14:00');
      at('2027-01-08T10:00');
      await preview({ days: [2, 4, 6] });
      expect((await preview({ time: '07:00' })).result.say).toBe('改成周二、周四、周六 07:00，下一次是1月9日。这样改可以吗？');
      expect((await preview({ days: [2, 4] })).result.say).toBe('改成周二、周四 07:00，下一次是1月12日。这样改可以吗？');
      expect((await preview({ start_stage: 2 })).result.say).toMatch(/^从"上强度"开始：标准俯卧撑，周二、周四 07:00，/);
      expect((await preview({ start_date: '2027-01-18' })).result.say).toMatch(/^从"打基础"开始：跪姿俯卧撑，周二、周四 07:00，/);
      await agree();
      expect((await goals())[0].planSchedule).toMatchObject({ days: [2, 4], byUser: true, time: '07:00' });
    });

    describe('正在练的，给看过一份以后又改了计划', () => {
      const [first, second, third] = PUSHUPS.stages;
      beforeEach(async () => {
        await startOn('2026-12-30T14:00');
        at('2027-01-08T10:00');
      });

      const longer = withStages(stage('打基础', practice('跪姿俯卧撑', 3, 30)), second, third);

      it('没答应改成周二、周四早上七点，只说重新排一下：日子和时间照目标上说好的，变的只有几分钟', async () => {
        await preview({ days: [2, 4], time: '07:00' });
        const { result, cards } = await preview({}, longer);
        expect(result.say).toBe('已经在练了，现在是第 1 段"打基础"，周一、周三、周五 19:30，下一次是今天。要按现在的计划重新排一遍吗？');
        expect(cards[0].plan!.kind).toBe('again');
        await agree(longer);
        expect((await goals())[0].planSchedule).toMatchObject({ days: [1, 3, 5], byUser: false, time: '19:30' });
        // 第 5 周起是第二段，那一段没改
        const upcoming = (await practices()).filter((t) => t.periodStart >= '2027-01-08').map((t) => `${t.title} ${when(t).slice(11)}`);
        expect(new Set(upcoming)).toEqual(new Set(['跪姿俯卧撑 19:30-20:00', '标准俯卧撑 19:30-19:50']));
      });

      it('说了行、因为改过没排成，接着重新给看：他答应的就是七点，照看过的那份', async () => {
        await preview({ time: '07:00' });
        const { call, save } = turn(longer);
        expect((await call('schedule_plan')).error).toContain('看过以后计划改了');
        expect((await call('preview_plan')).say).toBe('改成周一、周三、周五 07:00，下一次是1月11日。这样改可以吗？');
        save();
        expect((await agree(longer)).say).toBe('改好了，下一次是1月11日 07:00。');
      });

      it('答应的是从第二段重新开始：再给看还是从那一段、那一天重新开始；那一段没有了，说明一共只有几段', async () => {
        await preview({ start_stage: 2, start_date: '2027-01-18' });
        const { cards, call } = turn(withStages(first, stage('上强度', practice('标准俯卧撑', 3, 30))));
        await call('schedule_plan');
        await call('preview_plan');
        expect(cards[0].plan).toMatchObject({ kind: 'start', startStage: 2, startDate: '2027-01-18' });

        const shorter = turn(withStages(first));
        await shorter.call('schedule_plan');
        expect(await shorter.call('preview_plan')).toEqual({ error: '这份计划一共只有 1 段' });
      });
    });

    it('正在练的：给看过从第二段重新开始，又只说改成早上七点：只改时间，不悄悄重新开始', async () => {
      await startOn('2026-12-30T14:00');
      at('2027-01-08T10:00');
      await preview({ start_stage: 2, start_date: '2027-01-18' });
      const { result, cards, lines } = await preview({ time: '07:00' });
      expect(result.say).toBe('改成周一、周三、周五 07:00，下一次是1月11日。这样改可以吗？');
      expect(cards[0].plan).toMatchObject({ kind: 'change', startStage: 1, startDate: null });
      expect(lines).toContain('现在是第 1 段"打基础"');
    });

    it('照着排过的那份不算：练完了再开始，日子和时间重新由系统定', async () => {
      await startOn('2026-12-30T14:00', { days: [2, 4], time: '20:00' });
      await ds!.query('UPDATE tasks SET status = 2 WHERE level = 2');
      expect((await preview()).result.say).toBe(SAY);
    });
  });

  describe('目标上记着怎么排', () => {
    it('Scenario 目标上有说好的日子；Scenario 自建的计划：备注是做法和来源两行', async () => {
      const { messageId } = await preview();
      await agree();

      const [goal, first] = await all();
      expect(goal).toMatchObject({
        userId: user.id, level: 2, status: 1, title: '俯卧撑', periodStart: '2026-12-30', periodEnd: '2027-03-23',
        planId: 'u-pushups1', planStartStage: 1, planStartedOn: '2026-12-30',
        planSchedule: { days: [1, 3, 5], byUser: false, time: '19:30', through: '2027-01-28', weeks: 12, preview: messageId },
      });
      expect(first).toMatchObject({
        parentId: goal.id, level: 4, title: '跪姿俯卧撑', estimatedDurationMin: 20, planPractice: '跪姿俯卧撑', planSchedule: null,
        description: '跪姿俯卧撑要慢\n来源：《俯卧撑》· 打基础',
      });
    });

    it('计划比 30 天短：只记到计划的最后一天，以后加长了夜里才接得上；改时间也一样', async () => {
      const short = withStages({ ...PUSHUPS.stages[0], weeks: 2 });
      await preview({}, short);
      await agree(short);
      const scheduled = { periodEnd: '2027-01-12', planSchedule: { through: '2027-01-12', weeks: 2 } };
      expect(await goals()).toMatchObject([scheduled]);
      expect((await practices()).map((t) => t.periodStart).pop()).toBe('2027-01-11');

      at('2027-01-05T10:00');
      await preview({ time: '07:00' }, short);
      await agree(short);
      expect(await goals()).toMatchObject([scheduled]);
    });

    it('Scenario 不会有两个俯卧撑：说明已经在练、练到第几段；说行只是重新排，目标还是那一个', async () => {
      await startOn('2026-12-30T14:00');
      const [goal] = await goals();
      at('2027-01-08T10:00');

      const { result, cards } = await preview();
      expect(result.say).toBe('已经在练了，现在是第 1 段"打基础"，周一、周三、周五 19:30，下一次是今天。要按现在的计划重新排一遍吗？');
      expect(cards[0].plan!.kind).toBe('again');
      expect((await agree()).say).toBe('改好了，下一次是今晚 19:30。');

      expect(await goals()).toMatchObject([{ id: goal.id, planStartedOn: '2026-12-30', periodEnd: '2027-03-23' }]);
    });

    it.each([
      ['已经练完的', { status: 2 }], ['取消了的', { status: 3 }], ['最后一天已经过了的', { periodEnd: '2026-12-29' }], ['以前建的、没记说好日子的', { planSchedule: null }],
    ])('%s不算在练：再说开始，建新的', async (_, over) => {
      const schedule = { days: [2], byUser: true, time: '06:00', through: '2027-01-28', weeks: 12, preview: '1' };
      await seed({ level: 2, title: '俯卧撑', planId: 'u-pushups1', planStartStage: 1, planStartedOn: '2026-12-01', periodStart: '2026-12-01', periodEnd: '2027-02-22', planSchedule: schedule, ...over });

      expect((await preview()).result.say).toBe(SAY);
      await agree();

      expect(await goals()).toHaveLength(2);
    });

    it('Scenario 起步阶段超出范围：说明一共只有几段', async () => {
      for (const start_stage of [5, 0]) {
        const { result, cards } = await preview({ start_stage });
        expect(result).toEqual({ error: '这份计划一共只有 3 段' });
        expect(cards).toEqual([]);
      }
    });

    it('从第二段开始：总周数和最后一天只算后面的', async () => {
      const { result, lines } = await preview({ start_stage: 2 });
      expect(result.say).toMatch(/^从"上强度"开始：标准俯卧撑，/);
      expect(lines).toContain('一共 8 周，到 2027年2月23日');
      await agree();
      expect(await goals()).toMatchObject([{ planStartStage: 2, periodEnd: '2027-02-23', planSchedule: { weeks: 8 } }]);
      expect((await practices())[0].description).toBe('标准俯卧撑要慢\n来源：《俯卧撑》· 上强度');
    });

    it('界面是英文、计划是中文：说的话和卡片是英文，任务是计划的原文', async () => {
      const { result, lines } = await preview({}, PUSHUPS, 'en');
      expect(result).toEqual({
        say: 'Start with "打基础": 跪姿俯卧撑, on Mon, Wed and Fri at 19:30, 20 min each. 13 in the first 30 days. Does this work?',
        card: expect.stringMatching(/^[^一-鿿]+$/), next: expect.stringMatching(/^[^一-鿿]+$/),
      });
      expect(lines).toContain('First 30 days: 13, starting today');
      await busy('2027-01-06', '19:00', '20:30');
      expect(await agree(PUSHUPS, 'en')).toMatchObject({
        say: "You're all set. The first one is tonight at 19:30.", changed: ['Moved: Jan 6, now at 20:30 because of other plans'],
      });
      expect((await practices())[0]).toMatchObject({ title: '跪姿俯卧撑', description: '跪姿俯卧撑要慢\n来源：《俯卧撑》· 打基础' });
    });
  });

  describe('改时间和重新开始', () => {
    it('Scenario 改到早上七点：今天的七点已经过了就不排；第 1 天、最后一天不变，原来排得更远的排到原来那天；做完的不动', async () => {
      await startOn('2026-12-30T14:00');
      await doneBefore('2027-01-08');
      // 夜里已经接着排到 2 月 7 日
      await ds!.query(`UPDATE tasks SET plan_schedule = plan_schedule || '{"through": "2027-02-07"}' WHERE level = 2`);
      const [goal] = await goals(), done = (await practices()).filter((t) => t.status === 2);
      at('2027-01-08T10:00');

      const { result, lines, cards } = await preview({ time: '07:00' });
      expect(result.say).toBe('改成周一、周三、周五 07:00，下一次是1月11日。这样改可以吗？');
      expect(lines).toContain('接下来排好 12 次，下一次是1月11日');
      expect(cards[0].plan).toMatchObject({ days: [1, 3, 5], byUser: false, kind: 'change' });
      const { id, ...agreed } = await agree();

      expect(agreed).toEqual({ done: true, count: 12, say: '改好了，下一次是1月11日 07:00。' });
      const rows = await practices(), upcoming = rows.slice(done.length);
      expect(rows.slice(0, done.length)).toEqual(done);
      expect(upcoming[0].id).toBe(id);
      expect([upcoming[0].periodStart, upcoming[upcoming.length - 1].periodStart]).toEqual(['2027-01-11', '2027-02-05']);
      expect(new Set(upcoming.map((t) => when(t).slice(11)))).toEqual(new Set(['07:00-07:20']));
      const [changed] = await goals();
      expect(changed).toMatchObject({ id: goal.id, periodEnd: '2027-03-23', planStartedOn: '2026-12-30', planStartStage: 1 });
      expect(changed.planSchedule).toMatchObject({ days: [1, 3, 5], byUser: false, time: '07:00', through: '2027-02-07' });
    });

    it('只改日子：时间照旧；以后算用户自己说的日子', async () => {
      await startOn('2026-12-30T14:00', { time: '20:00' });
      at('2027-01-08T10:00');
      expect((await preview({ days: [2, 4] })).result.say).toBe('改成周二、周四 20:00，下一次是1月12日。这样改可以吗？');
      await agree();
      expect((await goals())[0].planSchedule).toMatchObject({ days: [2, 4], byUser: true, time: '20:00' });
    });

    it('今天的已经练完了：改时间以后今天不再排一次', async () => {
      await startOn('2026-12-30T14:00');
      await ds!.query(`UPDATE tasks SET status = 2 WHERE plan_practice IS NOT NULL AND period_start = '2026-12-30'`);
      expect((await preview({ time: '20:00' })).lines).toContain('接下来排好 12 次，下一次是1月1日');
      await agree();
      expect((await practices()).slice(0, 2).map(when)).toEqual(['2026-12-30 19:30-19:50', '2027-01-01 20:00-20:20']);
    });

    it('Scenario 停了三周，从第二段重新开始：那天是新的第 1 天；日子和时间照原来说好的；目标还是原来那一个', async () => {
      await startOn('2026-12-30T14:00', { days: [1, 3], time: '20:00' });
      await doneBefore('2027-01-05');
      const [goal] = await goals(), done = (await practices()).filter((t) => t.status === 2);
      at('2027-01-27T12:00'); // 星期三，中间没做的早过了

      const { result, cards } = await preview({ start_stage: 2 });
      expect(result.say).toMatch(/^从"上强度"开始：标准俯卧撑，周一、周三 20:00，/);
      expect(cards[0].plan!.kind).toBe('start');
      expect((await agree()).say).toBe('排好了，第一次是今晚 20:00。');

      expect(await goals()).toMatchObject([{
        id: goal.id, planStartStage: 2, planStartedOn: '2027-01-27', periodStart: '2027-01-27', periodEnd: '2027-03-23',
        planSchedule: { days: [1, 3], byUser: true, time: '20:00', through: '2027-02-25', weeks: 8 },
      }]);
      const rows = await practices();
      expect(rows.filter((t) => t.status === 2)).toEqual(done);
      expect(rows.filter((t) => t.periodStart >= '2027-01-27').map((t) => t.title)).toEqual([...Array(8).fill('标准俯卧撑'), '递增组']);
    });

    it('重新开始，过一夜再撤销：原来排得更远的也排到原来那天，撤销以后每天还是最多一次', async () => {
      await startOn('2026-12-30T14:00');
      await night('2027-01-06'); // 排到 2 月 5 日，星期五
      at('2027-01-06T10:00');
      await preview({ start_stage: 2 });
      await agree();
      expect((await goals())[0].planSchedule).toMatchObject({ through: '2027-02-05' });
      expect((await practices()).map((t) => t.periodStart).pop()).toBe('2027-02-05');

      await night('2027-01-07');
      await undo.undoLastChange(user.id);

      const days = (await practices()).map((t) => t.periodStart);
      expect(days).toEqual([...new Set(days)]);
      expect(days).toContain('2027-02-05');
    });

    it('说了哪天重新开始：从起步那一段起重新算，在那之前没做的也换掉', async () => {
      await startOn('2026-12-30T14:00', { start_stage: 2 });
      at('2027-01-08T10:00');
      expect((await preview({ start_date: '2027-01-18' })).result.say).toMatch(/^从"上强度"开始/);
      await agree();
      expect(await goals()).toMatchObject([{ planStartStage: 2, planStartedOn: '2027-01-18' }]);
      expect((await practices()).filter((t) => t.periodStart >= '2027-01-08')[0].periodStart).toBe('2027-01-18');
    });

    it('Scenario 改了计划以后重新排：还没做的都变成 30 分钟，日子和开始的钟点不变；多了一段，最后一天跟着变', async () => {
      await startOn('2026-12-30T14:00', { time: '18:30' });
      await doneBefore('2027-01-08');
      const before = await practices();
      at('2027-01-08T10:00');
      const edited = withStages(...['跪姿俯卧撑', '标准俯卧撑', '递增组', '自由组'].map((title, i) => stage(`第 ${i + 1} 段`, practice(title, 3, 30))));

      await preview({}, edited);
      await agree(edited);

      const after = await practices();
      expect(after.filter((t) => t.status === 2)).toEqual(before.filter((t) => t.status === 2));
      const upcoming = after.filter((t) => t.status === 1);
      expect(new Set(upcoming.map((t) => when(t).slice(11)))).toEqual(new Set(['18:30-19:00']));
      const days = before.filter((t) => t.status === 1).map((t) => t.periodStart);
      expect(upcoming.map((t) => t.periodStart).slice(0, days.length)).toEqual(days);
      expect(await goals()).toMatchObject([{ periodEnd: '2027-04-20', planSchedule: { weeks: 16 } }]);
    });

    it('Scenario 改错了撤回来：练习回到 19:30，以后接着排的也是；看过的那份又能用', async () => {
      await startOn('2026-12-30T14:00');
      const before = await all();
      at('2026-12-31T10:00');
      await preview({ time: '07:00' });
      await agree();
      expect((await goals())[0].planSchedule!.time).toBe('07:00');

      await undo.undoLastChange(user.id);

      expect(await all()).toEqual(before);
      expect((await agree()).done).toBe(true);
    });

    it('用户自己改过名字和最后一天：都不动，只排到那天', async () => {
      await startOn('2026-12-30T14:00');
      await ds!.query(`UPDATE tasks SET title = '每天动一动', period_end = '2027-01-20' WHERE level = 2`);
      at('2027-01-08T10:00');

      expect((await preview({ time: '20:00' })).lines).toContain('到你定的 1月20日 为止');
      await agree();

      expect(await goals()).toMatchObject([{ title: '每天动一动', periodEnd: '2027-01-20', planSchedule: { through: '2027-01-20' } }]);
      expect((await practices()).map((t) => t.periodStart).pop()).toBe('2027-01-20');
    });

    it('用户定的最后一天，碰巧和改过的计划一样长：以后还认得出是用户定的', async () => {
      await startOn('2026-12-30T14:00');
      await ds!.query(`UPDATE tasks SET period_end = '2027-02-23' WHERE level = 2`); // 正好 8 周
      at('2027-01-08T10:00');
      const shorter = withStages(...PUSHUPS.stages.slice(0, 2));
      await preview({}, shorter);
      await agree(shorter);
      const [goal] = await goals();
      expect(endByUser({ ...goal, planStartedOn: goal.planStartedOn!, planSchedule: goal.planSchedule! })).toBe('2027-02-23');
    });

    it('计划快结束了，剩下的日子里没有说的这几天：说清楚，不说 30 天排不下', async () => {
      await startOn('2026-12-30T14:00');
      await ds!.query(`UPDATE tasks SET period_end = '2027-01-09' WHERE level = 2`);
      at('2027-01-08T10:00');
      expect((await preview({ days: [7] })).result).toEqual({ error: '这份计划剩下的日子里没有这几天' });
      await busy('2027-01-08', '19:00', '23:00');
      expect((await preview({ days: [5] })).result).toEqual({ error: '这个时间 30 天里都排不下，请用户换个时间' });
    });

    it('看过怎么改以后把目标删掉了：说行也不建，要重新给看', async () => {
      await startOn('2026-12-30T14:00');
      at('2026-12-31T10:00');
      await preview({ time: '07:00' });
      await ds!.query('DELETE FROM tasks WHERE parent_id IS NOT NULL');
      await ds!.query('DELETE FROM tasks');

      expect((await agree()).error).toContain('先用 preview_plan 给他看');

      expect(await all()).toEqual([]);
    });

    describe('计划改短了，照现在的算已经练完', () => {
      const FINISHED = { error: '照现在的计划算已经练完了。问用户要不要从头再来，或者从第几段开始' };
      const FOUR_WEEKS = withStages(PUSHUPS.stages[0]);
      // 12 周的计划练到第 6 周，后面 30 天已经排好
      const weekSix = async () => {
        await startOn('2026-12-30T14:00');
        await startOn('2027-02-04T10:00');
        at('2027-02-05T10:00');
      };

      it('重新排一下、改时间：说明已经练完，问用户从哪里再来；说了从头，看过、同意以后还是那一个目标，每天最多一次', async () => {
        await weekSix();
        const [goal] = await goals();
        for (const args of [{}, { time: '07:00' }, { days: [2, 4] }]) {
          const { result, cards } = await preview(args, FOUR_WEEKS);
          expect(result).toEqual(FINISHED);
          expect(cards).toEqual([]);
        }

        expect((await preview({ start_stage: 1 }, FOUR_WEEKS)).result.say).toMatch(/^从"打基础"开始/);
        expect((await agree(FOUR_WEEKS)).done).toBe(true);

        expect(await goals()).toMatchObject([{ id: goal.id, planStartedOn: '2027-02-05', periodEnd: '2027-03-04', planSchedule: { through: '2027-03-04', weeks: 4 } }]);
        const rows = await practices(), days = rows.map((t) => t.periodStart);
        expect(new Set(days).size).toBe(days.length);
        expect(days[days.length - 1]).toBe('2027-03-03');
      });

      it('看过怎么改以后才改短的：说行也不动，再给看就说清楚已经练完', async () => {
        await weekSix();
        await preview({ time: '07:00' });
        const before = await all();
        expect((await agree(FOUR_WEEKS)).error).toContain('看过以后计划改了');
        expect(await all()).toEqual(before);
        expect((await preview({}, FOUR_WEEKS)).result).toEqual(FINISHED);
      });

      it('改短以后的最后一天给看过，第二天才说行：说明已经练完', async () => {
        await startOn('2026-12-30T14:00');
        at('2027-01-26T10:00');
        await preview({ days: [2] }, FOUR_WEEKS);
        at('2027-01-27T09:00');
        expect(await agree(FOUR_WEEKS)).toEqual(FINISHED);
      });

      it('起步的那一段已经没有了：也算练完；用户自己说的段超出范围，还是说一共只有几段', async () => {
        await startOn('2026-12-30T14:00', { start_stage: 3 });
        const plan = withStages(...PUSHUPS.stages.slice(0, 2));
        expect((await preview({}, plan)).result).toEqual(FINISHED);
        expect((await preview({ start_date: '2027-01-04' }, plan)).result).toEqual(FINISHED);
        expect((await preview({ start_stage: 3 }, plan)).result).toEqual({ error: '这份计划一共只有 2 段' });
      });
    });

    it('两份计划各排各的，互相避开', async () => {
      await startOn('2026-12-30T14:00');
      const { result } = await preview({}, OFFICIAL);
      expect(result.say).toContain('周一、周三、周五 20:00');
      await agree(OFFICIAL);
      expect((await goals()).map((g) => g.planId)).toEqual(['u-pushups1', 'plan-expression-12w']);
      expect(await practices()).toHaveLength(26);
    });
  });
});
