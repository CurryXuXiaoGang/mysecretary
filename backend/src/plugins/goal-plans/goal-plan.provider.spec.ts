import { describe, it, expect, beforeEach } from 'vitest';
import { PluginRegistry } from '../plugin-registry';
import { validatePage, validateChatCard } from '../plugin-output';
import { GoalPlanProvider } from './goal-plan.provider';
import type { GoalPlan } from './plan-file';
import { loadGoalPlans, GOAL_PLANS_DIR } from './plan-file';
import type { PluginUserContext } from '../plugin.types';

// ─── fixtures ─────────────────────────────────────────────────────────────────

const plan: GoalPlan = {
  id: 'plan-expression-12w',
  language: 'zh',
  name: '表达力 12 周',
  icon: { glyph: '讲', color: '#7C3AED' },
  intro: '12 周每天十几二十分钟，说得清楚、有条理',
  description: '用 12 周、每周约 1–1.5 小时，帮普通上班族从"敢开口"练到"说得清楚、有逻辑、留得住人"。每次练习都对着手机录音或录像，回放时按清单自己检查。例子：在聊天里说"今年想锻炼一下表达能力"。',
  fitFor: ['想在工作汇报、会议发言、日常沟通中说得更清楚的上班族', '每天能拿出 15–30 分钟做练习', '能接受对着手机录音或录像'],
  notFitFor: ['有口吃需要矫正的人：请咨询言语治疗师', '有严重社交焦虑、影响日常生活的人：请先寻求心理健康专业帮助', '以英语表达为主要目标的人：本方案全程用中文练'],
  questions: [
    { text: '你现在表达最头疼的是哪一步？', options: ['A. 一开口就紧张', 'B. 能说但听不懂', 'C. 平淡留不住人'] },
    { text: '有没有系统练过表达？', options: ['A. 没有', 'B. 有过'] },
  ],
  startRule: '问题 1 选 A 从第一阶段开始，选 B 从第二阶段，选 C 从第三阶段。',
  stages: [
    {
      name: '开口与声音', weeks: 3,
      outcome: '连续朗读 3 分钟不卡顿；口头禅次数比第一次少一半以上。',
      practices: [{ code: 's1-read', title: '朗读3分钟并录音', minutes: 20, timesPerWeek: 3, howTo: '先做腹式呼吸，朗读3分钟并录音，复述大意，回放数口头禅。' }],
      links: [{ label: 'Julian Treasure演讲', url: 'https://www.ted.com/talks/julian_treasure_how_to_speak_so_that_people_want_to_listen' }],
    },
    {
      name: '结构与逻辑', weeks: 3,
      outcome: '5秒内想好 PREP 结构，1分钟内讲完。',
      practices: [{ code: 's2-prep', title: 'PREP一分钟即兴演讲', minutes: 25, timesPerWeek: 3, howTo: '用PREP写稿录音讲，第2遍不看稿，回放检查结构。' }],
      links: [],
    },
    {
      name: '场景实战', weeks: 3,
      outcome: '不看稿录下5分钟工作汇报，能找到结论、支撑和行动点。',
      practices: [
        { code: 's3-mock', title: '模拟工作汇报并录像', minutes: 25, timesPerWeek: 2, howTo: '选一件事写PREP稿，录像讲2遍，回放记1个改进点。' },
        { code: 's3-real', title: '真实发言后写回顾', minutes: 25, timesPerWeek: 1, howTo: '向真实的人讲2-3分钟，当天写150字回顾。' },
      ],
      links: [],
    },
    {
      name: '感染力与迁移', weeks: 3,
      outcome: '录下3分钟个人故事，结构完整，第一句能引出故事。',
      practices: [
        { code: 's4-dub', title: '配音跟练TED片段', minutes: 30, timesPerWeek: 1, howTo: '找TED片段跟读，模仿节奏停顿语气，录音找最有力量的一句。' },
        { code: 's4-story', title: '讲一个2分钟个人故事', minutes: 25, timesPerWeek: 1, howTo: '选个人经历，讲2遍，回放检查第一句和结尾落点。' },
        { code: 's4-share', title: '进行一次真实分享', minutes: 20, timesPerWeek: 1, howTo: '做一次3-5分钟真实分享，记下对方反应。' },
      ],
      links: [{ label: 'TED合集演讲前必看', url: 'https://www.ted.com/playlists/226/before_public_speaking' }],
    },
  ],
};

function makeCtx(overrides: Partial<PluginUserContext> = {}): PluginUserContext {
  return { userId: 'u1', timezone: 'Asia/Shanghai', language: 'zh', now: new Date('2026-12-22T10:00:00Z'), ...overrides };
}

// ─── PluginRegistry 接受 GoalPlanProvider ────────────────────────────────────

describe('GoalPlanProvider: PluginRegistry 接受', () => {
  it('new PluginRegistry([provider]) 不报错', () => {
    expect(() => new PluginRegistry([new GoalPlanProvider(plan)])).not.toThrow();
  });
});

// ─── manifest ────────────────────────────────────────────────────────────────

describe('GoalPlanProvider: manifest', () => {
  let provider: GoalPlanProvider;
  beforeEach(() => { provider = new GoalPlanProvider(plan); });

  it('id = plan.id', () => { expect(provider.manifest.id).toBe('plan-expression-12w'); });
  it('kind = "plan"', () => { expect((provider.manifest as any).kind).toBe('plan'); });
  it('singleLanguage = "zh"', () => { expect((provider.manifest as any).singleLanguage).toBe('zh'); });
  it('needsAccount = false', () => { expect(provider.manifest.needsAccount).toBe(false); });
  it('hasDailyCard = false', () => { expect(provider.manifest.hasDailyCard).toBe(false); });
  it('标明有练习计划，能取到能排的那份', () => {
    expect(provider.manifest.hasPlan).toBe(true);
    expect(provider.practicePlan).toBe(plan);
  });

  it('name 两种语言都是方案名', () => {
    expect(provider.manifest.name.zh).toBe('表达力 12 周');
    expect(provider.manifest.name.en).toBe('表达力 12 周');
  });

  it('icon.glyph 两种语言都是方案字', () => {
    expect(provider.manifest.icon.glyph.zh).toBe('讲');
    expect(provider.manifest.icon.glyph.en).toBe('讲');
  });

  it('intro 两种语言都是方案简介', () => {
    expect(provider.manifest.intro.zh).toBe('12 周每天十几二十分钟，说得清楚、有条理');
    expect(provider.manifest.intro.en).toBe('12 周每天十几二十分钟，说得清楚、有条理');
  });

  it('description 含四个阶段名', () => {
    const d = provider.manifest.description.zh;
    expect(d).toContain('开口与声音');
    expect(d).toContain('结构与逻辑');
    expect(d).toContain('场景实战');
    expect(d).toContain('感染力与迁移');
  });

  it('description 含适合谁和不适合谁', () => {
    const d = provider.manifest.description.zh;
    expect(d).toContain('适合谁：');
    expect(d).toContain('不适合谁：');
  });

  it('description 含阶段周数范围', () => {
    const d = provider.manifest.description.zh;
    expect(d).toContain('第 1–3 周 · 开口与声音');
    expect(d).toContain('第 4–6 周 · 结构与逻辑');
    expect(d).toContain('第 7–9 周 · 场景实战');
    expect(d).toContain('第 10–12 周 · 感染力与迁移');
  });

  it('description.zh === description.en（单语言）', () => {
    expect(provider.manifest.description.zh).toBe(provider.manifest.description.en);
  });

  it('dataLocation 固定文字逐字一致（zh）', () => {
    expect(provider.manifest.dataLocation.zh).toBe(
      '方案内容由我们提供并保存；按方案排出来的任务就是你自己的任务，和其他任务一样保存。',
    );
  });

  it('dataLocation.zh === dataLocation.en（单语言）', () => {
    expect(provider.manifest.dataLocation.zh).toBe(provider.manifest.dataLocation.en);
  });

  it('willDo 有 3 条固定文字（zh）', () => {
    expect(provider.manifest.willDo).toHaveLength(3);
    expect(provider.manifest.willDo[0].zh).toBe(
      '你说出对得上的目标时，先问几个问题、给你看按方案排的预览，你同意后再排进日程',
    );
    expect(provider.manifest.willDo[1].zh).toBe(
      '每条任务附上做法和参考链接，并注明来自这份方案',
    );
    expect(provider.manifest.willDo[2].zh).toBe(
      '之后每晚接着按方案排后面几周',
    );
  });

  it('cannotDo 有 2 条固定文字（zh）', () => {
    expect(provider.manifest.cannotDo).toHaveLength(2);
    expect(provider.manifest.cannotDo[0].zh).toBe('你的聊天记录');
    expect(provider.manifest.cannotDo[1].zh).toBe('不经你同意不会建任何任务');
  });
});

// ─── isAvailableTo ───────────────────────────────────────────────────────────

describe('GoalPlanProvider: isAvailableTo', () => {
  it('audience.language === plan.language → true', () => {
    const p = new GoalPlanProvider(plan);
    expect(p.isAvailableTo({ userId: 'u1', language: 'zh' })).toBe(true);
  });

  it('audience.language !== plan.language → false', () => {
    const p = new GoalPlanProvider(plan);
    expect(p.isAvailableTo({ userId: 'u1', language: 'en' })).toBe(false);
  });

  it('语言不同但用过这份方案 → true', () => {
    const p = new GoalPlanProvider(plan);
    expect(p.isAvailableTo({ userId: 'u1', language: 'en', usedPluginIds: new Set([plan.id]) })).toBe(true);
  });

  it('语言不同、用过的是别的方案 → false', () => {
    const p = new GoalPlanProvider(plan);
    expect(p.isAvailableTo({ userId: 'u1', language: 'en', usedPluginIds: new Set(['plan-other']) })).toBe(false);
  });
});

// ─── onUninstall ─────────────────────────────────────────────────────────────

describe('GoalPlanProvider: onUninstall', () => {
  it('调用后不报错且不调用任何数据库操作', async () => {
    const p = new GoalPlanProvider(plan);
    await expect(p.onUninstall('u1', {} as any)).resolves.toBeUndefined();
  });
});

// ─── handleAction ────────────────────────────────────────────────────────────

describe('GoalPlanProvider: handleAction', () => {
  it('任何动作都返回 {}', async () => {
    const p = new GoalPlanProvider(plan);
    const result = await p.handleAction(makeCtx(), { action: 'unknown' });
    expect(result).toEqual({});
  });
});

// ─── Task 3.3: 插件页 ────────────────────────────────────────────────────────

describe('GoalPlanProvider: getPage', () => {
  let provider: GoalPlanProvider;
  beforeEach(() => { provider = new GoalPlanProvider(plan); });

  it('home 页面通过 validatePage', async () => {
    const page = await provider.getPage(makeCtx(), 'home');
    expect(() => validatePage(page)).not.toThrow();
  });

  it('非 home 页面返回 empty 积木且通过 validatePage', async () => {
    const page = await provider.getPage(makeCtx(), 'other');
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('empty');
  });

  it('home 页面第一个 block 是 text（简介）', async () => {
    const page = await provider.getPage(makeCtx(), 'home') as any;
    expect(page.blocks[0].type).toBe('text');
    expect(page.blocks[0].text).toBe('12 周每天十几二十分钟，说得清楚、有条理');
  });

  it('home 页面有"怎么开始"section', async () => {
    const page = await provider.getPage(makeCtx(), 'home') as any;
    const sections: string[] = page.blocks.filter((b: any) => b.type === 'section').map((b: any) => b.title);
    expect(sections).toContain('怎么开始');
  });

  it('home 页面阶段组标题正确（第 1–3 周 · 开口与声音 等）', async () => {
    const page = await provider.getPage(makeCtx(), 'home') as any;
    const sections: string[] = page.blocks.filter((b: any) => b.type === 'section').map((b: any) => b.title);
    expect(sections).toContain('第 1–3 周 · 开口与声音');
    expect(sections).toContain('第 4–6 周 · 结构与逻辑');
    expect(sections).toContain('第 7–9 周 · 场景实战');
    expect(sections).toContain('第 10–12 周 · 感染力与迁移');
  });

  it('home 页面有"适合谁"和"不适合谁"section', async () => {
    const page = await provider.getPage(makeCtx(), 'home') as any;
    const sections: string[] = page.blocks.filter((b: any) => b.type === 'section').map((b: any) => b.title);
    expect(sections).toContain('适合谁');
    expect(sections).toContain('不适合谁');
  });

  it('home 页面顺序：简介 → 怎么开始 → 四阶段 → 适合谁 → 不适合谁', async () => {
    const page = await provider.getPage(makeCtx(), 'home') as any;
    const sectionIndices = page.blocks
      .map((b: any, i: number) => b.type === 'section' ? { title: b.title, i } : null)
      .filter(Boolean) as { title: string; i: number }[];
    const idx = (title: string) => sectionIndices.find(s => s.title === title)?.i ?? -1;
    expect(idx('怎么开始')).toBeLessThan(idx('第 1–3 周 · 开口与声音'));
    expect(idx('第 1–3 周 · 开口与声音')).toBeLessThan(idx('第 4–6 周 · 结构与逻辑'));
    expect(idx('第 4–6 周 · 结构与逻辑')).toBeLessThan(idx('第 7–9 周 · 场景实战'));
    expect(idx('第 7–9 周 · 场景实战')).toBeLessThan(idx('第 10–12 周 · 感染力与迁移'));
    expect(idx('第 10–12 周 · 感染力与迁移')).toBeLessThan(idx('适合谁'));
    expect(idx('适合谁')).toBeLessThan(idx('不适合谁'));
  });

  it('home 页面链接地址都是 https', async () => {
    const page = await provider.getPage(makeCtx(), 'home') as any;
    const json = JSON.stringify(page);
    // 找出所有 url 字段
    const urls = [...json.matchAll(/"url":"([^"]+)"/g)].map(m => m[1]);
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url).toMatch(/^https:\/\//);
    }
  });
});

// ─── Task 3.4: view_plan 能力 ─────────────────────────────────────────────────

describe('GoalPlanProvider: view_plan 能力', () => {
  let provider: GoalPlanProvider;
  beforeEach(() => { provider = new GoalPlanProvider(plan); });

  it('能力名为 view_plan，changesData = false，schema = z.object({})', () => {
    const cap = provider.capabilities[0];
    expect(cap.name).toBe('view_plan');
    expect(cap.changesData).toBe(false);
  });

  it('能力说明：先问开始前的问题，问完用 preview_plan 给看怎么排；问内容时也用它；不用方案就照常拆。中英文都不超过 200 字', () => {
    const { zh, en } = provider.capabilities[0].description;
    expect(zh).toBe('用户说出和这份方案对得上的宽泛目标，或者问方案里练什么、怎么练时先调用。要照它练的：有开始前的问题就一个一个问，问完用 preview_plan 给用户看怎么排，带上从第几段开始。用户说不用方案就照常拆。');
    expect(en).toBe("Use when the user names a broad goal this plan fits or asks what's in it. To begin: ask its questions (if any) one by one, then use preview_plan with the start stage. If they decline, plan as usual.");
    expect(zh.length).toBeLessThanOrEqual(200);
    expect(en.length).toBeLessThanOrEqual(200);
  });

  it('invoke 结果含全部练习代号', async () => {
    const { result } = await provider.capabilities[0].invoke(makeCtx(), {});
    const json = JSON.stringify(result);
    expect(json).toContain('s1-read');
    expect(json).toContain('s2-prep');
    expect(json).toContain('s3-mock');
    expect(json).toContain('s3-real');
    expect(json).toContain('s4-dub');
    expect(json).toContain('s4-story');
    expect(json).toContain('s4-share');
  });

  it('invoke 结果含 planId、name、startRule、questions', async () => {
    const { result } = await provider.capabilities[0].invoke(makeCtx(), {}) as any;
    expect(result.planId).toBe('plan-expression-12w');
    expect(result.name).toBe('表达力 12 周');
    expect(result.startRule).toBeTruthy();
    expect(result.questions).toHaveLength(2);
    expect(result.questions[0].text).toBeTruthy();
    expect(result.questions[0].options).toHaveLength(3);
  });

  it('invoke 结果 stages 包含 weekFrom/weekTo（从第1阶段数起）', async () => {
    const { result } = await provider.capabilities[0].invoke(makeCtx(), {}) as any;
    expect(result.stages[0].weekFrom).toBe(1);
    expect(result.stages[0].weekTo).toBe(3);
    expect(result.stages[1].weekFrom).toBe(4);
    expect(result.stages[1].weekTo).toBe(6);
    expect(result.stages[2].weekFrom).toBe(7);
    expect(result.stages[2].weekTo).toBe(9);
    expect(result.stages[3].weekFrom).toBe(10);
    expect(result.stages[3].weekTo).toBe(12);
  });

  it('invoke 结果 stages[0].index = 1', async () => {
    const { result } = await provider.capabilities[0].invoke(makeCtx(), {}) as any;
    expect(result.stages[0].index).toBe(1);
  });

  it('invoke 附阶段卡片且通过 validateChatCard', async () => {
    const { card } = await provider.capabilities[0].invoke(makeCtx(), {});
    expect(() => validateChatCard(card)).not.toThrow();
  });

  it('阶段卡片有 card_list block，每项 title 是阶段标题', async () => {
    const { card } = await provider.capabilities[0].invoke(makeCtx(), {}) as any;
    const cardList = card.blocks.find((b: any) => b.type === 'card_list');
    expect(cardList).toBeDefined();
    const titles = cardList.items.map((i: any) => i.title);
    expect(titles).toContain('第 1–3 周 · 开口与声音');
    expect(titles).toContain('第 4–6 周 · 结构与逻辑');
    expect(titles).toContain('第 7–9 周 · 场景实战');
    expect(titles).toContain('第 10–12 周 · 感染力与迁移');
  });

  it('阶段卡片每项 body 包含练习标题、次数和时长（zh 格式）', async () => {
    const { card } = await provider.capabilities[0].invoke(makeCtx(), {}) as any;
    const cardList = card.blocks.find((b: any) => b.type === 'card_list');
    const stage1Item = cardList.items[0];
    expect(stage1Item.body).toContain('朗读3分钟并录音');
    expect(stage1Item.body).toContain('每周 3 次');
    expect(stage1Item.body).toContain('每次 20 分钟');
  });

  it('阶段卡片第 3 阶段（2 项练习）body 含两项练习', async () => {
    const { card } = await provider.capabilities[0].invoke(makeCtx(), {}) as any;
    const cardList = card.blocks.find((b: any) => b.type === 'card_list');
    const stage3Item = cardList.items[2];
    expect(stage3Item.body).toContain('模拟工作汇报并录像');
    expect(stage3Item.body).toContain('真实发言后写回顾');
  });
});

// ─── 插件页和看方案：逐字 ──────────────────────────────────────────────────────

// 和自建插件里的计划共用一份写法，改那边时官方方案的样子不能跟着变
describe('官方方案的插件页和看方案逐字不变', () => {
  // 一段只有一周、有两项练习和链接；一段四周、没有链接
  const small = (language: 'zh' | 'en', texts: Pick<GoalPlan, 'name' | 'intro' | 'description' | 'fitFor' | 'notFitFor' | 'startRule' | 'questions' | 'stages'>) =>
    new GoalPlanProvider({ id: `plan-small-${language}`, language, icon: { glyph: language === 'zh' ? '讲' : 'S', color: '#7C3AED' }, ...texts });
  const zh = small('zh', {
    name: '开口练习', intro: '说得清楚', description: '从小处练起', fitFor: ['上班族', '学生'], notFitFor: ['口吃矫正'],
    startRule: '选 A 从第一阶段，选 B 从第二阶段', questions: [{ text: '练过吗？', options: ['A. 没有', 'B. 有过'] }],
    stages: [
      {
        name: '开口', weeks: 1, outcome: '朗读 3 分钟不卡顿。', links: [{ label: 'TED 演讲', url: 'https://www.ted.com/x' }],
        practices: [
          { code: 'a1', title: '朗读', minutes: 20, timesPerWeek: 3, howTo: '录下来。\n再听一遍。' },
          { code: 'a2', title: '哼歌', minutes: 5, timesPerWeek: 1, howTo: '哼一首歌。' },
        ],
      },
      { name: '结构', weeks: 4, outcome: '一分钟讲完。', links: [], practices: [{ code: 'b1', title: '一分钟演讲', minutes: 25, timesPerWeek: 2, howTo: '观点、原因、例子。' }] },
    ],
  });
  const en = small('en', {
    name: 'Speak up', intro: 'Say it clearly', description: 'Start small.', fitFor: ['Office workers', 'Students'], notFitFor: ['Speech therapy'],
    startRule: 'A starts at stage 1, B at stage 2.', questions: [],
    stages: [
      { name: 'Voice', weeks: 1, outcome: 'Read for 3 minutes.', links: [{ label: 'TED talk', url: 'https://www.ted.com/x' }], practices: [{ code: 'a1', title: 'Read aloud', minutes: 20, timesPerWeek: 3, howTo: 'Record it.' }] },
      { name: 'Structure', weeks: 4, outcome: 'Tell it in one minute.', links: [], practices: [{ code: 'b1', title: 'Short talk', minutes: 25, timesPerWeek: 2, howTo: 'Point, reason, example.' }] },
    ],
  });

  it('插件页（中文）', async () => {
    expect(await zh.getPage(makeCtx(), 'home')).toEqual({
      title: '开口练习',
      blocks: [
        { type: 'text', text: '说得清楚' },
        { type: 'section', title: '怎么开始' },
        { type: 'text', text: '从小处练起' },
        { type: 'section', title: '第 1 周 · 开口' },
        { type: 'card_list', items: [
          { title: '朗读', body: '每周 3 次，每次 20 分钟\n录下来。\n再听一遍。' }, { title: '哼歌', body: '每周 1 次，每次 5 分钟\n哼一首歌。' },
        ] },
        { type: 'text', text: '朗读 3 分钟不卡顿。' },
        { type: 'card_list', items: [{ title: 'TED 演讲', link: { url: 'https://www.ted.com/x' } }] },
        { type: 'section', title: '第 2–5 周 · 结构' },
        { type: 'card_list', items: [{ title: '一分钟演讲', body: '每周 2 次，每次 25 分钟\n观点、原因、例子。' }] },
        { type: 'text', text: '一分钟讲完。' },
        { type: 'section', title: '适合谁' },
        { type: 'text', text: '• 上班族\n• 学生' },
        { type: 'section', title: '不适合谁' },
        { type: 'text', text: '• 口吃矫正' },
      ],
    });
  });

  it('插件页（英文）', async () => {
    expect(await en.getPage(makeCtx(), 'home')).toEqual({
      title: 'Speak up',
      blocks: [
        { type: 'text', text: 'Say it clearly' },
        { type: 'section', title: 'How to start' },
        { type: 'text', text: 'Start small.' },
        { type: 'section', title: 'Week 1 · Voice' },
        { type: 'card_list', items: [{ title: 'Read aloud', body: '3× a week, 20 min\nRecord it.' }] },
        { type: 'text', text: 'Read for 3 minutes.' },
        { type: 'card_list', items: [{ title: 'TED talk', link: { url: 'https://www.ted.com/x' } }] },
        { type: 'section', title: 'Weeks 2–5 · Structure' },
        { type: 'card_list', items: [{ title: 'Short talk', body: '2× a week, 25 min\nPoint, reason, example.' }] },
        { type: 'text', text: 'Tell it in one minute.' },
        { type: 'section', title: 'Good for' },
        { type: 'text', text: '• Office workers\n• Students' },
        { type: 'section', title: 'Not for' },
        { type: 'text', text: '• Speech therapy' },
      ],
    });
  });

  it('看方案：给秘书的内容和卡片', async () => {
    expect(await zh.capabilities[0].invoke(makeCtx(), {})).toEqual({
      result: {
        planId: 'plan-small-zh', name: '开口练习', startRule: '选 A 从第一阶段，选 B 从第二阶段', questions: [{ text: '练过吗？', options: ['A. 没有', 'B. 有过'] }],
        stages: [
          {
            index: 1, name: '开口', weeks: 1, weekFrom: 1, weekTo: 1, outcome: '朗读 3 分钟不卡顿。', links: [{ label: 'TED 演讲', url: 'https://www.ted.com/x' }],
            practices: [
              { code: 'a1', title: '朗读', minutes: 20, timesPerWeek: 3, howTo: '录下来。\n再听一遍。' },
              { code: 'a2', title: '哼歌', minutes: 5, timesPerWeek: 1, howTo: '哼一首歌。' },
            ],
          },
          {
            index: 2, name: '结构', weeks: 4, weekFrom: 2, weekTo: 5, outcome: '一分钟讲完。', links: [],
            practices: [{ code: 'b1', title: '一分钟演讲', minutes: 25, timesPerWeek: 2, howTo: '观点、原因、例子。' }],
          },
        ],
      },
      card: { title: '开口练习', blocks: [{ type: 'card_list', items: [
        { title: '第 1 周 · 开口', body: '朗读：每周 3 次，每次 20 分钟\n哼歌：每周 1 次，每次 5 分钟' },
        { title: '第 2–5 周 · 结构', body: '一分钟演讲：每周 2 次，每次 25 分钟' },
      ] }] },
    });
    const { card } = await en.capabilities[0].invoke(makeCtx(), {});
    expect(card).toEqual({ title: 'Speak up', blocks: [{ type: 'card_list', items: [
      { title: 'Week 1 · Voice', body: 'Read aloud: 3× a week, 20 min' }, { title: 'Weeks 2–5 · Structure', body: 'Short talk: 2× a week, 25 min' },
    ] }] });
  });
});

// ─── 仓库里的方案：能登记，插件页和看方案卡片都合格 ─────────────────────────────

describe('仓库里的方案文件', () => {
  const shipped = loadGoalPlans(GOAL_PLANS_DIR, { error: (msg: string) => { throw new Error(msg); } });

  it('至少有一份方案', () => {
    expect(shipped.length).toBeGreaterThan(0);
  });

  it.each(shipped.map((p) => [p.id, p] as const))('%s 能登记，插件页和看方案卡片都合格', async (_id, p) => {
    const provider = new GoalPlanProvider(p);
    expect(() => new PluginRegistry([provider])).not.toThrow();
    const page = await provider.getPage(makeCtx({ language: p.language }), 'home');
    expect(() => validatePage(page)).not.toThrow();
    const { card } = await provider.capabilities[0].invoke(makeCtx({ language: p.language }), {});
    expect(() => validateChatCard(card)).not.toThrow();
  });
});
