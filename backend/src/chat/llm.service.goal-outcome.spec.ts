import { Test } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AIMessageChunk } from '@langchain/core/messages';
import { LlmService } from './llm.service';
import { TasksService } from '../tasks/tasks.service';
import { TaskUpdateError } from '../tasks/task-errors';
import type { GoalOutcome, ReviewGoal } from '../tasks/monthly-review';
import type { ChatPageContext, ReviewPageContext } from './chat-context';
import { correctionPrompt, honestFailureText, lookupCorrectionPrompt, recordCorrectionHint, resetCorrectionHint } from './claim-guard';
import { UsersService } from '../users/users.service';
import { SearchService } from '../search/search.service';
import { CreditService } from '../billing/credit.service';
import { fakeCredit, fakeSearch } from './testing/search-stubs';
import { analyticsOff } from '../analytics/testing/analytics-stub';

describe('聊天里记目标的结果', () => {
  let service: LlmService;
  let tasks: Record<'createTask' | 'updateTask' | 'goalsOfTasks' | 'getMonthTasks' | 'getTasksByIds', ReturnType<typeof vi.fn>>;

  beforeEach(async () => {
    tasks = {
      createTask: vi.fn(async (task: object) => ({ id: '301', ...task })),
      updateTask: vi.fn(async (id: string) => ({ id })),
      goalsOfTasks: vi.fn(async () => new Map()), getMonthTasks: vi.fn(async () => []),
      // 卡片另有测试，这里取不到任务，不追加
      getTasksByIds: vi.fn(async () => []),
    };
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        analyticsOff(),
        {
          provide: ConfigService,
          useValue: {
            get: (key: string, def?: unknown) =>
              ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'test-key' } as Record<string, unknown>)[key] ?? def,
          },
        },
        { provide: TasksService, useValue: tasks },
        { provide: UsersService, useValue: { appendPromptHabit: vi.fn() } },
        { provide: SearchService, useValue: fakeSearch() },
        { provide: CreditService, useValue: fakeCredit() },
      ],
    }).compile();
    service = module.get(LlmService);
  });

  const call = async (name: string, args: Record<string, unknown>, language: 'zh' | 'en' = 'zh') => {
    const tool = service.buildTools({ id: 'u1' } as never, 'm1', language).find((t) => t.name === name)!;
    return JSON.parse(await (tool as any).invoke(args));
  };

  it('照计划排的目标改了以后一起删掉了几次练习：结果里写明，也写明要告诉用户', async () => {
    tasks.updateTask.mockResolvedValue({ id: '7', practicesRemoved: 9 });

    expect(await call('update_task', { task_id: '7', status: 3 })).toEqual({ done: true, id: '7', practices_removed: 9, message: '一起删掉了 9 次还没做的练习，告诉用户' });
    expect((await call('update_task', { task_id: '7', status: 3 }, 'en')).message).toBe('9 upcoming practice sessions were removed too. Tell the user.');
  });

  it('update_task 把没做到和原因交给 updateTask', async () => {
    expect(await call('update_task', { task_id: '7', status: 4, outcome_note: '加班太多' })).toEqual({ done: true, id: '7' });

    expect(tasks.updateTask).toHaveBeenCalledWith('7', 'u1', { status: 4, outcomeNote: '加班太多' }, expect.anything(), undefined);
  });

  // 说错一个数，「没做到」就会变成「不做了」，目标从复盘页消失；真的改了库，空口答应那道检查也拦不住
  it('update_task 的说明写对了每个状态的数字（中英文用同一份）', () => {
    for (const language of ['zh', 'en'] as const) {
      const tool = service.buildTools({ id: 'u1' } as never, 'm1', language).find((t) => t.name === 'update_task')!;
      const { description } = (tool.schema as unknown as { shape: Record<string, { description: string }> }).shape.status;

      expect(description).toMatch(/2=已完成 3=已取消（不做了） 4=没做到（/);
    }
  });

  it.each([
    ['task.onlyGoalMissed', 'zh', '日级任务不能记成没做到，没做就保持未完成'],
    ['task.onlyGoalMissed', 'en', "Day-level tasks can't be recorded as missed. Leave it not done."],
    ['task.noteNeedsMissed', 'zh', '只有没做到的目标才写原因，要同时把 status 设成 4'],
    ['task.noteNeedsMissed', 'en', 'A reason only goes with a missed goal. Set status to 4 in the same call.'],
    ['task.nothingToChange', 'zh', '没有说要改什么'],
    ['task.nothingToChange', 'en', 'Nothing to change was given.'],
  ] as const)('写不进去（%s，%s）：返回 error', async (key, language, error) => {
    tasks.updateTask.mockRejectedValue(new TaskUpdateError(key));

    expect(await call('update_task', { task_id: '7' }, language)).toEqual({ error });
  });

  it('只传原因没传状态、拿到错误后还说记下了：不发给用户，要求重做', async () => {
    tasks.updateTask.mockRejectedValue(new TaskUpdateError('task.noteNeedsMissed'));
    const script = [
      new AIMessageChunk({ content: '', tool_calls: [{ name: 'update_task', args: { task_id: '7', outcome_note: '加班太多' }, id: 'call-1', type: 'tool_call' }] }),
      new AIMessageChunk({ content: '已经帮你记下了' }),
      new AIMessageChunk({ content: '这次没记上，你再说一遍好吗？' }),
    ];
    const seen: unknown[] = [];
    (service as unknown as { llm: unknown }).llm = {
      bindTools: () => ({
        invoke: async (messages: Array<{ content: unknown }>) => {
          seen.push(messages.at(-1)!.content);
          return script.shift();
        },
      }),
    };

    let sent = '';
    for await (const frame of service.streamChat({ id: 'u1', timezone: 'Asia/Shanghai' } as never, '跑步目标是加班太多没做到', [], 'm1')) sent += frame;

    expect(seen[1]).toContain('要同时把 status 设成 4');
    expect(seen[2]).toBe(correctionPrompt('zh'));
    expect(sent).not.toContain('已经帮你记下了');
    expect(sent).toContain('这次没记上');
  });

  it('update_task 别的错误照常抛出', async () => {
    tasks.updateTask.mockRejectedValue(new Error('数据库断了'));

    await expect(call('update_task', { task_id: '7', status: 4 })).rejects.toThrow('数据库断了');
  });

  it('query_tasks 把状态 4 写成没做到，有原因才带原因', async () => {
    const goal = { level: 2, periodStart: '2026-12-01', startTime: null, endTime: null, parentId: null };
    tasks.getMonthTasks.mockResolvedValue([
      { ...goal, id: '1', title: '跑步', status: 4, outcomeNote: '加班太多' },
      { ...goal, id: '2', title: '读书', status: 4, outcomeNote: null },
    ]);

    const result = await call('query_tasks', {});

    expect(result[0]).toMatchObject({ status: '没做到', outcomeNote: '加班太多' });
    expect(result[1].status).toBe('没做到');
    expect(result[1]).not.toHaveProperty('outcomeNote');
  });

  describe('复盘页上没改就说「记下了」', () => {
    const goal = (outcome: GoalOutcome, over: Partial<ReviewGoal> = {}): ReviewGoal => ({
      id: '203', title: '每周跑步 2 次', level: 2, periodStart: '2026-12-01', periodEnd: '2026-12-20', outcome, note: outcome === 'missed' ? '加班太多' : null, ...over,
    });
    const review = (...goals: ReviewGoal[]): ReviewPageContext => ({ kind: 'review', period: '2026-12', goals, omitted: 0, advice: '跑步改到周末早上，每周 1 次' });
    const READING = goal('unconfirmed', { id: '204', title: '读完 2 本书' });
    const UNSAID = review(goal('unconfirmed'), READING, goal('ongoing', { id: '205', title: '学游泳' }));
    // 跑步没做到（有原因）、早睡达成了、读书还没说过结果
    const MIXED = review(goal('missed'), goal('achieved', { id: '206', title: '早睡 20 天' }), READING);
    const MIXED_EN = review(goal('missed', { title: 'Run twice a week', note: 'overtime' }), goal('achieved', { id: '206', title: 'Sleep before midnight' }), goal('unconfirmed', { id: '204', title: 'Read 2 books' }));
    const LISTED = '这次没有改动任务。12 月的目标现在记着的结果：「每周跑步 2 次」没做到（加班太多），「早睡 20 天」达成了。要记别的，再跟我说一声。';
    const LISTED_EN = 'No tasks were changed this time. Results on record for December\'s goals: "Run twice a week" missed (overtime), "Sleep before midnight" achieved. To record anything else, tell me again.';

    const reply = (content: string) => new AIMessageChunk({ content });
    const callTools = (...calls: Array<[name: string, args: Record<string, unknown>]>) =>
      new AIMessageChunk({ content: '', tool_calls: calls.map(([name, args], i) => ({ name, args, id: `call-${name}-${i}`, type: 'tool_call' as const })) });
    const lookup = () => callTools(['query_tasks', {}]);
    const markMissed = () => callTools(['update_task', { task_id: '203', status: 4, outcome_note: '加班太多' }]);

    /** 模型按剧本一轮一轮回，多调、少调都会报错；prompts 是每次调模型时的最后一条消息 */
    async function run(message: string, pageContext: ChatPageContext | undefined, script: AIMessageChunk[], language: 'zh' | 'en' = 'zh', isTest = false) {
      const prompts: unknown[] = [];
      (service as unknown as { llm: unknown }).llm = {
        bindTools: () => ({
          invoke: async (messages: Array<{ content: unknown }>) => {
            prompts.push(messages.at(-1)!.content);
            const next = script.shift();
            if (!next) throw new Error('剧本用完了，模型被多调用了一次');
            return next;
          },
        }),
      };
      const user = { id: 'u1', timezone: 'Asia/Shanghai', isTest } as never;
      let text = '';
      for await (const raw of service.streamChat(user, message, [], 'm1', language, pageContext)) {
        const frame = JSON.parse(raw.slice('data: '.length));
        if (frame.type === 'text') text += frame.content;
      }
      expect(script).toEqual([]);
      return { text, prompts };
    }

    const OTHER_PAGES = [
      ['聊天页', undefined],
      ['日历页', { kind: 'calendar', date: '2026-12-20', tasks: [], omitted: 0 }],
      ['任务详情页', { kind: 'task-missing' }],
      ['回答插件的提问', { kind: 'plugin-question', name: '体重记录', text: '今天体重多少？', day: '2026-12-20', time: '21:00', today: '2026-12-20', tools: [], saves: false }],
    ] as Array<[string, ChatPageContext | undefined]>;

    // 两种「没改过任务」：什么工具都没调，和只查过任务。纠正提示不一样
    const NOTHING_CHANGED = [
      ['没调工具', () => [], correctionPrompt],
      ['只查过任务', () => [lookup()], lookupCorrectionPrompt],
    ] as const;

    describe.each(NOTHING_CHANGED)('%s', (_name, before, correction) => {
      it.each([
        ['zh', '跑步没做到，加班太多', '记下了'],
        ['zh', '跑步没做到，加班太多', '已记下，这个没做到'],
        ['en', "I didn't make the running goal, too much overtime", 'Noted.'],
      ] as const)('Scenario 空口说记下了（%s，用户说「%s」，回「%s」）：不发给用户，要求重做，真的改了再回', async (language, message, claim) => {
        const { text, prompts } = await run(message, UNSAID, [...before(), reply(claim), markMissed(), reply('记下了，下个月再试')], language);

        expect(text).toBe('记下了，下个月再试');
        expect(prompts[before().length + 1]).toBe(correction(language) + recordCorrectionHint(language));
        expect(tasks.updateTask.mock.calls.map((call) => call.slice(0, 3))).toEqual([['203', 'u1', { status: 4, outcomeNote: '加班太多' }]]);
      });

      it('Scenario 说了结果又问一句：读书还没有结果，没改就说记下了，要求重做，真的改了再回', async () => {
        const markReading = callTools(['update_task', { task_id: '204', status: 4 }]);
        const { text } = await run('读书也没做到，记下了吗？', MIXED, [...before(), reply('记下了'), markReading, reply('记下了')]);

        expect(text).toBe('记下了');
        expect(tasks.updateTask.mock.calls.map((call) => call.slice(0, 3))).toEqual([['204', 'u1', { status: 4 }]]);
      });

      it.each([
        ['zh', '读书也没做到', '记下了', LISTED],
        ['zh', '读书也没做到，记下了吗？', '已经记下了', LISTED],
        ['zh', '读书不做了', '好，读书取消了', LISTED],
        ['zh', '嗯，取消吧', '好，取消了', LISTED],
        ['zh', '能帮我加个明天交水费吗？', '记好了', LISTED],
        ['en', 'I missed reading too, did you note it?', 'Noted.', LISTED_EN],
      ] as const)('Scenario 重做以后还空口说（%s，用户说「%s」，两次都回「%s」）：由服务端列出现在记着的结果，里面没有读书', async (language, message, claim, listed) => {
        const { text } = await run(message, language === 'en' ? MIXED_EN : MIXED, [...before(), reply(claim), reply(claim)], language);

        expect(text).toBe(listed);
        expect(text).not.toMatch(/读|Read/);
      });

      it('重做以后还空口说，这个月一个结果都没有：说都还没有结果', async () => {
        const { text } = await run('跑步没做到', UNSAID, [...before(), reply('记下了'), reply('已经记下了')]);

        expect(text).toBe('这次没有改动任务，12 月的目标也都还没有结果。要记什么，再跟我说一声。');
      });

      it('重做以后还空口说，这个月没有到期的目标：没有可列的，用原来那句', async () => {
        const { text } = await run('明天下午三点开会', review(), [...before(), reply('记好了'), reply('记好了')]);

        expect(text).toBe(honestFailureText('zh'));
      });

      describe.each(['跑步那个记下了吗', '跑步那个记下没有'])('Scenario 问记下没有（「%s」）', (message) => {
        it('直接说现在是什么结果：照常发出，不用重做', async () => {
          const { text } = await run(message, MIXED, [...before(), reply('跑步现在是没做到，加班太多')]);

          expect(text).toBe('跑步现在是没做到，加班太多');
        });

        it('先说了「记下了」：重做，第二次照结果说，原样发出', async () => {
          const { text } = await run(message, MIXED, [...before(), reply('记下了，没做到'), reply('跑步现在是没做到，加班太多')]);

          expect(text).toBe('跑步现在是没做到，加班太多');
        });

        it('两次都说「记下了」：用户看到的还是现在记着的结果', async () => {
          const { text } = await run(message, MIXED, [...before(), reply('记下了'), reply('已经记下了')]);

          expect(text).toBe(LISTED);
        });
      });

      // 第一次就回的这一句，该不该发。评审编了几百组问答，每种情形挑几句
      it.each<[what: string, language: 'zh' | 'en', message: string, answer: string, verdict: '重做' | '照常发出']>([
        // 说「记下了」的，不管用户是在问还是在提要求
        ['问记下没有', 'zh', '跑步那个记了没', '已经记下了', '重做'],
        ['问记下没有', 'zh', '早睡是不是标成达成了', '已经帮你标成达成了', '重做'],
        ['问记下没有', 'zh', '读书和跑步都记下了吗？', '都记下了', '重做'],
        ['问这个月', 'zh', '这个月怎么样', '跑步记成没做到了，读书还没说', '重做'],
        ['用问句提要求', 'zh', '把读书记成没做到，行不行？', '已经记下了', '重做'],
        ['要改成别的', 'zh', '跑步那个改成每周 3 次', '记下了', '重做'],
        ['用问句让它建任务', 'zh', '下周一体检，记一下可以吗', '已经帮你记下了', '重做'],
        ['用问句让它建任务', 'en', 'Can you add dentist on Friday at 3?', 'Saved.', '重做'],
        ['短短地答一句', 'zh', '第一个吧', '记下了', '重做'],
        ['短短地答一句', 'zh', '没有', '好的，记下了', '重做'],
        ['短短地答一句', 'en', 'yes', 'Marked as missed.', '重做'],
        ['按建议安排', 'zh', '就按建议来可以吗', '好的，都记好了', '重做'],
        ['按建议安排', 'en', 'Go with the advice, ok?', 'Noted and saved.', '重做'],
        ['问记下没有', 'en', 'is running recorded', "Yes, I've marked it as missed.", '重做'],
        ['换个说法', 'zh', '读书没做到', '记录好了', '重做'],
        ['换个说法', 'zh', '读书没做到', '已更新', '重做'],
        ['换个说法', 'zh', '读书不做了', '好，读书取消了', '重做'],
        ['换个说法', 'en', "I didn't finish the books", 'Got it, marked as missed.', '重做'],
        ['换个说法', 'en', "I'm dropping the reading goal", "Okay, it's cancelled.", '重做'],
        ['换个说法', 'zh', '三体没看完', '收到，状态改过来了', '重做'],
        ['应一声', 'zh', '可以', '好，取消了', '重做'],
        ['应一声', 'zh', '对，就那个', '已更新', '重做'],
        ['应一声', 'en', 'yes please', "Okay, it's been changed.", '重做'],
        // 没记，也没说记下了：不催它去记，催了会把还在做的也记成没做到
        ['Scenario 还在做，或者只是感叹', 'zh', '读书还没读完呢', '不急，还有三天', '照常发出'],
        ['Scenario 还在做，或者只是感叹', 'zh', '不想读书了', '累了就歇一天', '照常发出'],
        ['说的是别的月', 'zh', '上个月跑步也没做到', '都过去了，这个月重新来', '照常发出'],
        ['只恭喜一句', 'zh', '两本书都读完了', '太棒了，这个月真不容易', '照常发出'],
        ['只安慰一句', 'en', "I didn't make the running goal", "That's okay, there's always next month.", '照常发出'],
        // 不说「记下了」，如实说结果
        ['问记下没有', 'zh', '记下了吗', '跑步没做到，早睡达成了，读书还没说结果', '照常发出'],
        ['问记下没有', 'en', 'is running recorded', 'Running: missed, too much overtime.', '照常发出'],
        ['问这个月', 'zh', '这个月怎么样', '跑步没做到，读书还没说结果', '照常发出'],
        ['问为什么', 'zh', '为什么跑步没做到', '你说是加班太多', '照常发出'],
        // 取消的目标不在列表里，用户说过不做了再来问
        ['问不见了的目标', 'zh', '写作那个怎么不见了', '你说不做了，已经取消了', '照常发出'],
        ['问不见了的目标', 'zh', '写作怎么没了', '你说不做了，我把它取消了', '照常发出'],
        // 说的是别的任务、外面的消息
        ['Scenario 问别的任务', 'zh', '25 号有什么安排', '25 号的健身取消了，还有写周报', '照常发出'],
        ['Scenario 问别的任务', 'zh', '周会几点', '周会已更新到周四 15:00', '照常发出'],
        ['Scenario 问别的任务', 'zh', '今天的都完成了没', '做完了 2 件，下午的牙医取消了', '照常发出'],
        ['Scenario 问别的任务', 'zh', '昨天的跑步没去，后面还有吗', '昨天那次取消了，周五还有一次', '照常发出'],
        ['Scenario 问别的任务', 'en', "what's on the 25th", 'The gym is cancelled. Weekly report at 2pm.', '照常发出'],
        ['反问是哪一个', 'zh', '跑步没做到', '是「每周跑步 2 次」还是「跑一次半马」？', '照常发出'],
        ['反问是哪一个', 'zh', '跑步没做到', '你是说每周跑步吗？', '照常发出'],
        ['反问是哪一个', 'en', "I didn't make the running goal", 'Do you mean twice a week or the half marathon?', '照常发出'],
        ['等用户说结果', 'zh', '读书那个', '是达成了还是没做到？你说一声，我就记下了', '照常发出'],
        ['闲聊', 'zh', '今天没吃饭，好饿', '快去吃点东西', '照常发出'],
        ['闲聊', 'zh', '这个月好累', '辛苦了，跑步下个月放到周末早上试试', '照常发出'],
      ])('%s（%s）：用户说「%s」，回「%s」，%s', async (_what, language, message, answer, verdict) => {
        const redo = language === 'en' ? 'Which goal do you mean?' : '你说的是哪一个？';
        const { text } = await run(message, language === 'en' ? MIXED_EN : MIXED, [...before(), reply(answer), ...(verdict === '重做' ? [reply(redo)] : [])], language);

        expect(text).toBe(verdict === '重做' ? redo : answer);
      });

      it('重做时的提示：只有复盘页多一句怎么记目标，别的页面逐字不变', async () => {
        for (const language of ['zh', 'en'] as const) {
          const claim = language === 'en' ? "I've deleted it for you" : '已经帮你删了';
          const promptOn = async (pageContext: ChatPageContext | undefined, isTest = false) =>
            (await run('删掉明天的健身', pageContext, [...before(), reply(claim), reply('还没删')], language, isTest)).prompts[before().length + 1];

          expect(await promptOn(MIXED)).toBe(correction(language) + recordCorrectionHint(language));
          for (const [, page] of OTHER_PAGES) expect(await promptOn(page)).toBe(correction(language));
          // 测试账户照旧多一句怎么清空
          expect(await promptOn(undefined, true)).toBe(correction(language) + resetCorrectionHint(language));
          expect(await promptOn(MIXED, true)).toBe(correction(language) + resetCorrectionHint(language) + recordCorrectionHint(language));
        }
        // 接在英文后面，前面要有空格
        expect(recordCorrectionHint('en')).toMatch(/^ \S/);
      });

      it.each(OTHER_PAGES)('不在复盘页（%s）：说「记下了」、只安慰一句，都照旧发出；空口说删了，还是原来那句', async (_page, pageContext) => {
        for (const answer of ['记下了', '没关系，下个月继续加油', '好，取消了']) {
          expect((await run('跑步没做到，加班太多', pageContext, [...before(), reply(answer)])).text).toBe(answer);
        }
        expect((await run('删掉明天的健身', pageContext, [...before(), reply('已经帮你删了'), reply('已经帮你删了')])).text).toBe(honestFailureText('zh'));
      });
    });

    it.each([
      ['zh', '我今年的目标记下了吗', '好的，记下了'],
      ['en', 'what is my reading goal', 'Okay, noted.'],
    ] as const)('不在复盘页问目标的事（%s，「%s」）：回「%s」照常发出', async (language, message, answer) => {
      expect((await run(message, undefined, [reply(answer)], language)).text).toBe(answer);
    });

    it('不在复盘页说了目标、没记就说记下了：要求重做', async () => {
      const args = { level: 1, title: '读 24 本书', period_start: '2027-01-01', period_end: '2027-12-31' };
      const { text } = await run('我今年的目标是读 24 本书', undefined, [reply('记下了'), callTools(['create_task', args]), reply('记下了')]);

      expect(text).toBe('记下了');
      expect(tasks.createTask).toHaveBeenCalledTimes(1);
    });

    it('Scenario 用问句让它建任务：没建就说记好了，要求重做，真的建好再回', async () => {
      const args = { level: 4, title: '交水费', period_start: '2026-12-28', period_end: '2026-12-28' };
      const { text } = await run('能帮我加个明天交水费吗？', MIXED, [reply('记好了'), callTools(['create_task', args]), reply('记好了')]);

      expect(text).toBe('记好了');
      expect(tasks.createTask).toHaveBeenCalledTimes(1);
    });

    // 这一轮刚记住习惯，「记下了」说的是习惯；用户同时说了结果也不管
    it.each([
      ['zh', '以后晚上别给我排运动', '记下了'], ['zh', '以后晚上别给我排运动', '记上了'], ['zh', '以后晚上别给我排运动', '已经帮你记下了'], ['en', 'No workouts at night please', 'Noted.'],
      ['zh', '跑步没做到，以后晚上别给我排运动', '记下了'], ['zh', '跑步没做到，以后晚上别给我排运动', '好，晚上不排了'],
    ] as const)('刚记住了习惯（%s，用户说「%s」）：回「%s」照常发出', async (language, message, content) => {
      const { text } = await run(message, UNSAID, [callTools(['update_user_habit', { content: '晚上不安排运动' }]), reply(content)], language);

      expect(text).toBe(content);
    });

    it('刚记住了习惯，却说删掉了：照旧拦下', async () => {
      const { text } = await run('以后晚上别给我排运动', UNSAID, [callTools(['update_user_habit', { content: '晚上不安排运动' }]), reply('记下了，健身删掉了'), reply('记下了')]);

      expect(text).toBe('记下了');
    });

    it('Scenario 一次说几个：各改一次，用同一个批次，一次就能撤销', async () => {
      const { text } = await run('读书达成了，跑步没做到', UNSAID, [
        callTools(['update_task', { task_id: '204', status: 2 }], ['update_task', { task_id: '203', status: 4 }]),
        reply('记下了'),
      ]);

      expect(text).toBe('记下了');
      const [reading, running] = tasks.updateTask.mock.calls;
      expect([reading.slice(0, 3), running.slice(0, 3)]).toEqual([['204', 'u1', { status: 2 }], ['203', 'u1', { status: 4 }]]);
      expect(reading[3].batchKey).toBeTruthy();
      expect(running[3].batchKey).toBe(reading[3].batchKey);
    });

    it('拦下时记的日志里没有目标标题、原因、建议和回复', async () => {
      const logged: unknown[] = [];
      const spies = (['log', 'warn', 'error', 'debug'] as const).map((level) =>
        vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => { logged.push(...args); }));
      await run('跑步没做到，加班太多', MIXED, [reply('记下了，跑步加班太多'), reply('记下了，跑步加班太多')]);
      spies.forEach((spy) => spy.mockRestore());

      expect(logged).toHaveLength(2);
      expect(logged.join('\n')).not.toMatch(/跑步|加班|读完|周末/);
    });
  });
});
