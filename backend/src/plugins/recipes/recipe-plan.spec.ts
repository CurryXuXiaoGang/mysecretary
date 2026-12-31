import { describe, expect, it } from 'vitest';
import type { Language } from '../../i18n/language';
import { PUSHUPS } from '../testing/pushups';
import { checkRecipePackage, RECIPE_LIMITS } from './recipe-package';
import { toPracticePlan, type RecipePlan } from './recipe-plan';

type Stage = RecipePlan['stages'][number];
type Practice = Stage['practices'][number];

const long = (n: number) => '字'.repeat(n);
const practice = (over: Partial<Practice> = {}): Practice => ({ title: '跪姿俯卧撑', timesPerWeek: 3, minutes: 20, ...over });
const stage = (over: Partial<Stage> = {}): Stage => ({ name: '打基础', weeks: 4, outcome: '一次能做 15 个跪姿的', practices: [practice()], ...over });
const planOf = (...stages: Stage[]): RecipePlan => ({ start: '开始练俯卧撑', stages });
const check = (plan: unknown, language: Language = 'zh', messages: Language = language) =>
  checkRecipePackage({ ...PUSHUPS, language, ...(language === 'en' ? { icon: { ...PUSHUPS.icon, glyph: 'P' } } : {}), plan }, language, messages);
const issuesOf = (...args: Parameters<typeof check>) => check(...args).issues ?? [];

describe('练习计划：每个数的两边', () => {
  const weeks = (...all: number[]) => planOf(...all.map((n) => stage({ weeks: n })));
  const times = (...all: number[]) => planOf(stage({ practices: all.map((n) => practice({ timesPerWeek: n })) }));

  it.each<[string, RecipePlan, RecipePlan, string, string, string]>([
    ['段数最少', planOf(stage()), planOf(), 'plan.stages', '练习计划至少要有一段', 'The practice plan needs at least one part'],
    ['段数最多', weeks(4, 4, 4, 4, 4, 4), weeks(4, 4, 4, 4, 4, 4, 4), 'plan.stages', '练习计划最多 6 段', 'The practice plan can have at most 6 parts'],
    ['一共几周', weeks(12, 12, 12, 12, 4), weeks(12, 12, 12, 12, 5), 'plan.stages', '练习计划一共最多 52 周', 'The practice plan can be at most 52 weeks in total'],
    ['一段最少几周', weeks(1), weeks(0), 'plan.stages.0.weeks', '第 1 段要练 1–12 周', 'Part 1 must be 1–12 weeks long'],
    ['一段最多几周', weeks(12), weeks(13), 'plan.stages.0.weeks', '第 1 段要练 1–12 周', 'Part 1 must be 1–12 weeks long'],
    ['练习最少几项', planOf(stage()), planOf(stage({ practices: [] })), 'plan.stages.0.practices', '第 1 段至少要有一项练习', 'Part 1 needs at least one exercise'],
    ['练习最多几项', times(1, 1, 1), times(1, 1, 1, 1), 'plan.stages.0.practices', '第 1 段最多 3 项练习', 'Part 1 can have at most 3 exercises'],
    ['每周最少几次', times(1), times(0), 'plan.stages.0.practices.0.timesPerWeek', '第 1 段第 1 项每周要练 1–7 次', 'Part 1, exercise 1: must be 1–7 times a week'],
    ['一段每周合计', times(4, 3), times(4, 4), 'plan.stages.0.practices', '第 1 段一周最多练 7 次', 'Part 1: 7 times a week at most'],
    ['每次最少几分钟', planOf(stage({ practices: [practice({ minutes: 5 })] })), planOf(stage({ practices: [practice({ minutes: 4 })] })),
      'plan.stages.0.practices.0.minutes', '第 1 段第 1 项每次要练 5–120 分钟', 'Part 1, exercise 1: must be 5–120 minutes each time'],
    ['每次最多几分钟', planOf(stage({ practices: [practice({ minutes: 120 })] })), planOf(stage({ practices: [practice({ minutes: 121 })] })),
      'plan.stages.0.practices.0.minutes', '第 1 段第 1 项每次要练 5–120 分钟', 'Part 1, exercise 1: must be 5–120 minutes each time'],
    ['开始的那句话', { ...planOf(stage()), start: long(30) }, { ...planOf(stage()), start: long(31) },
      'plan.start', '想开始时说的那句话最多 30 个字符', 'What you say to start can be at most 30 characters'],
  ])('%s：刚好合格，超一不合格', (_what, fits, over, path, zh, en) => {
    expect(issuesOf(fits)).toEqual([]);
    expect(issuesOf(over)).toEqual([{ path, reason: zh }]);
    expect(issuesOf(over, 'zh', 'en')).toEqual([{ path, reason: en }]);
  });

  it('一项练习每周 7 次合格；8 次时这一项和这一段的合计都不合格', () => {
    expect(issuesOf(times(7))).toEqual([]);
    expect(issuesOf(times(8))).toEqual([
      { path: 'plan.stages.0.practices.0.timesPerWeek', reason: '第 1 段第 1 项每周要练 1–7 次' }, { path: 'plan.stages.0.practices', reason: '第 1 段一周最多练 7 次' },
    ]);
  });

  // 上限按插件的语言，不按界面语言：英文插件在中文界面里编辑，还是英文的那套
  it.each<[string, (text: string) => RecipePlan, number, number, string, string, string]>([
    ['段的名字', (name) => planOf(stage(), stage({ name })), 8, 20, 'plan.stages.1.name', '第 2 段的名字太长了，最多 {max} 个字符', 'The name of part 2 is too long: {max} characters at most'],
    ['练到什么程度', (outcome) => planOf(stage(), stage({ outcome })), 60, 120, 'plan.stages.1.outcome', '第 2 段"练到什么程度"最多 {max} 个字符', 'Part 2: "What you\'ll be able to do" can be at most {max} characters'],
    ['练什么', (title) => planOf(stage(), stage({ practices: [practice(), practice({ title })] })), 20, 40, 'plan.stages.1.practices.1.title', '第 2 段第 2 项"练什么"最多 {max} 个字符', 'Part 2, exercise 2: "What to do" can be at most {max} characters'],
    ['怎么练', (howTo) => planOf(stage(), stage({ practices: [practice(), practice({ howTo })] })), 150, 300, 'plan.stages.1.practices.1.howTo', '第 2 段第 2 项"怎么练"最多 {max} 个字符', 'Part 2, exercise 2: "How" can be at most {max} characters'],
  ])('%s的字数：中文插件和英文插件各一套上限，刚好合格，超一不合格', (_what, withText, zhMax, enMax, path, zh, en) => {
    expect(issuesOf(withText(long(zhMax)), 'zh')).toEqual([]);
    expect(issuesOf(withText(long(zhMax + 1)), 'zh')).toEqual([{ path, reason: zh.replace('{max}', `${zhMax}`) }]);
    expect(issuesOf(withText('a'.repeat(enMax)), 'en')).toEqual([]);
    expect(issuesOf(withText('a'.repeat(enMax + 1)), 'en')).toEqual([{ path, reason: en.replace('{max}', `${enMax}`) }]);
    expect(issuesOf(withText('a'.repeat(enMax + 1)), 'en', 'zh')).toEqual([{ path, reason: zh.replace('{max}', `${enMax}`) }]);
  });

  it('上限给两端用：键名和数字照约好的', () => {
    expect(RECIPE_LIMITS).toMatchObject({
      planStages: 6, planPractices: 3, planStageWeeks: 12, planTotalWeeks: 52, planTimes: 7, planMinutesMin: 5, planMinutesMax: 120,
      planStageNameZh: 8, planStageNameEn: 20, planOutcomeZh: 60, planOutcomeEn: 120, planPracticeZh: 20, planPracticeEn: 40,
      planHowToZh: 150, planHowToEn: 300, planWish: 300,
    });
  });
});

describe('练习计划：没写的、写得不对的', () => {
  it('Scenario 只有练习计划：合格', () => {
    expect(check(PUSHUPS.plan)).toEqual({ ok: true, pkg: PUSHUPS });
  });

  it('Scenario 一周练太多次：指出是第 2 段，说明一周最多练 7 次', () => {
    const twice = stage({ practices: [practice({ timesPerWeek: 4 }), practice({ timesPerWeek: 4 })] });
    expect(issuesOf(planOf(stage(), twice))).toEqual([{ path: 'plan.stages.1.practices', reason: '第 2 段一周最多练 7 次' }]);
  });

  it.each<[string, RecipePlan, string, string, string]>([
    ['开始的话', { ...planOf(stage()), start: ' ' }, 'plan.start', '还没写想开始时说的那句话', "Add what you'll say when you want to start"],
    ['段的名字', planOf(stage(), stage({ name: ' ' })), 'plan.stages.1.name', '第 2 段还没写名字', 'Part 2 needs a name'],
    ['练到什么程度', planOf(stage(), stage({ outcome: '' })), 'plan.stages.1.outcome', '第 2 段还没写练到什么程度', "Part 2: add what you'll be able to do"],
    ['练什么', planOf(stage(), stage({ practices: [practice(), practice({ title: '\n' })] })), 'plan.stages.1.practices.1.title', '第 2 段第 2 项还没写练什么', 'Part 2, exercise 2: add what to do'],
  ])('没写%s：写明是哪一处', (_what, plan, path, zh, en) => {
    expect(issuesOf(plan)).toEqual([{ path, reason: zh }]);
    expect(issuesOf(plan, 'zh', 'en')).toEqual([{ path, reason: en }]);
  });

  it('几处都不对时全列出来，顺序和改计划那一页从上到下一样', () => {
    const wrong = stage({ name: '', weeks: 0, outcome: '', practices: [practice({ title: '', timesPerWeek: 8, minutes: 0, howTo: long(151) })] });
    expect(issuesOf({ start: '', stages: [wrong, stage({ weeks: 60 })] }).map((i) => i.path)).toEqual([
      'plan.stages.0.name', 'plan.stages.0.weeks',
      'plan.stages.0.practices.0.title', 'plan.stages.0.practices.0.timesPerWeek', 'plan.stages.0.practices.0.minutes', 'plan.stages.0.practices.0.howTo',
      'plan.stages.0.practices', 'plan.stages.0.outcome', 'plan.stages.1.weeks', 'plan.stages', 'plan.start',
    ]);
  });

  it.each<[string, unknown, string]>([
    ['不是一份计划', '开始练', 'plan'],
    ['没有段', { start: '开始练' }, 'plan.stages'],
    ['周数是小数', planOf(stage({ weeks: 1.5 })), 'plan.stages.0.weeks'],
    ['次数是文字', { start: '开始练', stages: [stage({ practices: [practice({ timesPerWeek: '3' as never })] })] }, 'plan.stages.0.practices.0.timesPerWeek'],
    ['分钟是小数', planOf(stage({ practices: [practice({ minutes: 20.5 })] })), 'plan.stages.0.practices.0.minutes'],
  ])('%s：说格式不对，指到那一处', (_what, plan, path) => {
    expect(issuesOf(plan)).toEqual([{ path, reason: '内容的格式不对，关掉这一页重新打开再试' }]);
  });

  it('整理：去掉首尾空格，没写怎么练的不带这个键，练习代号和多余的键不存', () => {
    const raw = {
      start: ' 开始练俯卧撑 ', extra: 1,
      stages: [{
        name: ' 打基础 ', weeks: 4, outcome: ' 一次能做 15 个\n', id: 'x',
        practices: [{ title: ' 跪姿俯卧撑 ', timesPerWeek: 3, minutes: 20, howTo: '  ', code: 's1p1' }, { title: '平板支撑', timesPerWeek: 1, minutes: 5, howTo: ' 收紧肚子\n别塌腰 ' }],
      }],
    };
    expect(check(raw).pkg?.plan).toStrictEqual({
      start: '开始练俯卧撑',
      stages: [{
        name: '打基础', weeks: 4, outcome: '一次能做 15 个',
        practices: [{ title: '跪姿俯卧撑', timesPerWeek: 3, minutes: 20 }, { title: '平板支撑', timesPerWeek: 1, minutes: 5, howTo: '收紧肚子\n别塌腰' }],
      }],
    });
  });

  it('没有计划的插件包整理出来不多这个键', () => {
    const { plan: _plan, ...rest } = PUSHUPS;
    expect('plan' in checkRecipePackage({ ...rest, page: { show: 'text', text: '说明' } }, 'zh', 'zh').pkg!).toBe(false);
  });
});

describe('toPracticePlan：变成能排的样子', () => {
  it('代号按位置给；没写怎么练是空串，没有参考链接；名字、语言、开始的话照插件包', () => {
    const plan = planOf(stage({ practices: [practice({ howTo: '膝盖着地' }), practice({ title: '平板支撑', timesPerWeek: 1, minutes: 5 })] }), stage({ name: '上强度', weeks: 2 }));
    expect(toPracticePlan('u-pushups1', { ...PUSHUPS, plan })).toEqual({
      id: 'u-pushups1', language: 'zh', name: '俯卧撑', start: '开始练俯卧撑',
      stages: [
        {
          name: '打基础', weeks: 4, outcome: '一次能做 15 个跪姿的', links: [],
          practices: [
            { code: 's1p1', title: '跪姿俯卧撑', timesPerWeek: 3, minutes: 20, howTo: '膝盖着地' },
            { code: 's1p2', title: '平板支撑', timesPerWeek: 1, minutes: 5, howTo: '' },
          ],
        },
        { name: '上强度', weeks: 2, outcome: '一次能做 15 个跪姿的', links: [], practices: [{ code: 's2p1', title: '跪姿俯卧撑', timesPerWeek: 3, minutes: 20, howTo: '' }] },
      ],
    });
    expect(toPracticePlan('u-pushups2', { ...PUSHUPS, language: 'en', plan }).language).toBe('en');
  });
});
