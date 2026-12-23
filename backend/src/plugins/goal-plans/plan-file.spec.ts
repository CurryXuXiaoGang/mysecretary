import { describe, it, expect, vi } from 'vitest';
import { join } from 'path';
import { existsSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { mkdtempSync, writeFileSync } from 'fs';
import * as yaml from 'js-yaml';
import { parseGoalPlan, loadGoalPlans, GOAL_PLANS_DIR, GoalPlanFileError } from './plan-file';

// ─── 合格方案的最小 fixture ───────────────────────────────────────────────────

const validZh = {
  id: 'plan-test-zh',
  language: 'zh',
  name: '测试方案',
  icon: { glyph: '测', color: '#123456' },
  intro: '这是简介，不超过三十字',
  description: '这是详细说明',
  fitFor: ['适合人群一'],
  notFitFor: ['不适合人群一'],
  questions: [],
  startRule: '从第一阶段开始',
  stages: [{
    name: '第一阶段',
    weeks: 4,
    outcome: '结束时能做到这件事',
    practices: [{ code: 'p1-do', title: '练习一', minutes: 20, timesPerWeek: 3, howTo: '怎么做这件事具体说明' }],
    links: [],
  }],
};

function withStage(override: Partial<typeof validZh.stages[0]>) {
  return { ...validZh, stages: [{ ...validZh.stages[0], ...override }] };
}
function withPractice(override: Partial<typeof validZh.stages[0]['practices'][0]>) {
  return withStage({ practices: [{ ...validZh.stages[0].practices[0], ...override }] });
}

// ─── 合格方案通过 ─────────────────────────────────────────────────────────────

describe('parseGoalPlan: 合格方案不报错', () => {
  it('zh 方案合格', () => {
    expect(() => parseGoalPlan(validZh, 'valid.yaml')).not.toThrow();
  });

  it('en 方案合格', () => {
    const en = {
      ...validZh,
      id: 'plan-test-en',
      language: 'en',
      icon: { glyph: 'AB', color: '#ABCDEF' },
      intro: 'A short intro under 80 chars',
    };
    expect(() => parseGoalPlan(en, 'valid-en.yaml')).not.toThrow();
  });
});

// ─── 编号规则 ─────────────────────────────────────────────────────────────────

describe('parseGoalPlan: 编号', () => {
  it('不以 plan- 开头 → 编号格式不合格', () => {
    expect(() => parseGoalPlan({ ...validZh, id: 'bad-id-no-prefix' }, 'x.yaml'))
      .toThrow(/编号/);
  });

  it('超过 40 个字符 → 编号超过 40 个字符', () => {
    const id = 'plan-' + 'a'.repeat(36); // plan- + 36 = 41 chars
    expect(() => parseGoalPlan({ ...validZh, id }, 'x.yaml'))
      .toThrow(/编号/);
  });

  it('含大写字母 → 不合格', () => {
    expect(() => parseGoalPlan({ ...validZh, id: 'plan-BadId' }, 'x.yaml'))
      .toThrow(/编号/);
  });
});

// ─── 语言 ─────────────────────────────────────────────────────────────────────

describe('parseGoalPlan: 语言', () => {
  it('language 不是 zh/en → 语言必须是 zh 或 en', () => {
    expect(() => parseGoalPlan({ ...validZh, language: 'fr' }, 'x.yaml'))
      .toThrow(/语言/);
  });
});

// ─── 图标 ─────────────────────────────────────────────────────────────────────

describe('parseGoalPlan: 图标', () => {
  it('zh 方案图标不是单个汉字 → 中文图标必须是一个汉字', () => {
    expect(() => parseGoalPlan({ ...validZh, icon: { glyph: 'AB', color: '#123456' } }, 'x.yaml'))
      .toThrow(/中文图标必须是一个汉字/);
  });

  it('en 方案图标含小写 → 英文图标必须是一到两个大写拉丁字母', () => {
    const en = { ...validZh, id: 'plan-en2', language: 'en', icon: { glyph: 'ab', color: '#123456' },
      intro: 'Short intro' };
    expect(() => parseGoalPlan(en, 'x.yaml'))
      .toThrow(/英文图标必须是一到两个大写拉丁字母/);
  });

  it('en 方案图标超过两个字母 → 不合格', () => {
    const en = { ...validZh, id: 'plan-en3', language: 'en', icon: { glyph: 'ABC', color: '#123456' },
      intro: 'Short intro' };
    expect(() => parseGoalPlan(en, 'x.yaml'))
      .toThrow(/英文图标必须是一到两个大写拉丁字母/);
  });

  it('颜色格式不合格 → 颜色格式不合格', () => {
    expect(() => parseGoalPlan({ ...validZh, icon: { glyph: '测', color: 'red' } }, 'x.yaml'))
      .toThrow(/颜色格式不合格/);
  });
});

// ─── 简介长度 ──────────────────────────────────────────────────────────────────

describe('parseGoalPlan: 简介长度', () => {
  it('zh 简介超过 30 字 → 中文简介超过 30 个字', () => {
    expect(() => parseGoalPlan({ ...validZh, intro: '这'.repeat(31) }, 'x.yaml'))
      .toThrow(/中文简介超过 30 个字/);
  });

  it('en 简介超过 80 字符 → 英文简介超过 80 个字符', () => {
    const en = { ...validZh, id: 'plan-en4', language: 'en', icon: { glyph: 'AB', color: '#123456' },
      intro: 'A'.repeat(81) };
    expect(() => parseGoalPlan(en, 'x.yaml'))
      .toThrow(/英文简介超过 80 个字符/);
  });
});

// ─── 问题 ─────────────────────────────────────────────────────────────────────

describe('parseGoalPlan: 问题', () => {
  it('超过 2 个问题 → 问题最多 2 个', () => {
    const q = { text: '问', options: ['A', 'B'] };
    expect(() => parseGoalPlan({ ...validZh, questions: [q, q, q] }, 'x.yaml'))
      .toThrow(/问题最多 2 个/);
  });

  it('选项少于 2 个 → 每个问题的选项在 2 到 4 个之间', () => {
    expect(() => parseGoalPlan({ ...validZh, questions: [{ text: '问', options: ['A'] }] }, 'x.yaml'))
      .toThrow(/每个问题的选项在 2 到 4 个之间/);
  });

  it('选项超过 4 个 → 每个问题的选项在 2 到 4 个之间', () => {
    expect(() => parseGoalPlan({ ...validZh, questions: [{ text: '问', options: ['A','B','C','D','E'] }] }, 'x.yaml'))
      .toThrow(/每个问题的选项在 2 到 4 个之间/);
  });
});

// ─── 阶段 ─────────────────────────────────────────────────────────────────────

describe('parseGoalPlan: 阶段', () => {
  it('0 个阶段 → 阶段数必须在 1 到 6 之间', () => {
    expect(() => parseGoalPlan({ ...validZh, stages: [] }, 'x.yaml'))
      .toThrow(/阶段数必须在 1 到 6 之间/);
  });

  it('7 个阶段 → 阶段数必须在 1 到 6 之间', () => {
    const s = validZh.stages[0];
    expect(() => parseGoalPlan({ ...validZh, stages: [s,s,s,s,s,s,s] }, 'x.yaml'))
      .toThrow(/阶段数必须在 1 到 6 之间/);
  });

  it('阶段 weeks=0 → 每个阶段的持续周数必须在 1 到 12 之间', () => {
    expect(() => parseGoalPlan(withStage({ weeks: 0 }), 'x.yaml'))
      .toThrow(/每个阶段的持续周数必须在 1 到 12 之间/);
  });

  it('阶段 weeks=13 → 每个阶段的持续周数必须在 1 到 12 之间', () => {
    expect(() => parseGoalPlan(withStage({ weeks: 13 }), 'x.yaml'))
      .toThrow(/每个阶段的持续周数必须在 1 到 12 之间/);
  });

  it('所有阶段周数之和 > 52 → 所有阶段周数之和不能超过 52 周', () => {
    const bigStage = { ...validZh.stages[0], weeks: 12 };
    const stages = [bigStage, bigStage, bigStage, bigStage, { ...bigStage, weeks: 5 }]; // 12*4+5=53
    expect(() => parseGoalPlan({ ...validZh, stages }, 'x.yaml'))
      .toThrow(/所有阶段周数之和不能超过 52 周/);
  });
});

// ─── 练习 ─────────────────────────────────────────────────────────────────────

describe('parseGoalPlan: 练习', () => {
  it('0 项练习 → 每个阶段的练习数必须在 1 到 3 之间', () => {
    expect(() => parseGoalPlan(withStage({ practices: [] }), 'x.yaml'))
      .toThrow(/每个阶段的练习数必须在 1 到 3 之间/);
  });

  it('4 项练习 → 每个阶段的练习数必须在 1 到 3 之间', () => {
    const p = validZh.stages[0].practices[0];
    expect(() => parseGoalPlan(withStage({ practices: [
      { ...p, code: 'p-a' }, { ...p, code: 'p-b' }, { ...p, code: 'p-c' }, { ...p, code: 'p-d' },
    ] }), 'x.yaml'))
      .toThrow(/每个阶段的练习数必须在 1 到 3 之间/);
  });

  it('练习代号含大写 → 练习代号格式不合格', () => {
    expect(() => parseGoalPlan(withPractice({ code: 'P1-bad' }), 'x.yaml'))
      .toThrow(/练习代号格式不合格/);
  });

  it('练习代号为空 → 练习代号格式不合格', () => {
    expect(() => parseGoalPlan(withPractice({ code: '' }), 'x.yaml'))
      .toThrow(/练习代号格式不合格/);
  });

  it('练习代号跨阶段重复 → 练习代号重复', () => {
    const p = validZh.stages[0].practices[0];
    const stage2 = { ...validZh.stages[0], name: '第二阶段', practices: [{ ...p, code: 'p1-do' }] };
    expect(() => parseGoalPlan({ ...validZh, stages: [validZh.stages[0], stage2] }, 'x.yaml'))
      .toThrow(/练习代号重复/);
  });

  it('练习标题超过 20 个字 → 任务标题超过 20 个字', () => {
    expect(() => parseGoalPlan(withPractice({ title: '这个标题超过二十个字啊这里超过二十个字了吧' }), 'x.yaml'))
      .toThrow(/任务标题超过 20 个字/);
  });

  it('howTo 超过 150 个字 → 做法超过 150 个字', () => {
    expect(() => parseGoalPlan(withPractice({ howTo: '字'.repeat(151) }), 'x.yaml'))
      .toThrow(/做法超过 150 个字/);
  });

  it('minutes=4 → 每次时长必须在 5 到 120 分钟之间', () => {
    expect(() => parseGoalPlan(withPractice({ minutes: 4 }), 'x.yaml'))
      .toThrow(/每次时长必须在 5 到 120 分钟之间/);
  });

  it('minutes=121 → 每次时长必须在 5 到 120 分钟之间', () => {
    expect(() => parseGoalPlan(withPractice({ minutes: 121 }), 'x.yaml'))
      .toThrow(/每次时长必须在 5 到 120 分钟之间/);
  });

  it('timesPerWeek=0 → 每周次数必须在 1 到 7 之间', () => {
    expect(() => parseGoalPlan(withPractice({ timesPerWeek: 0 }), 'x.yaml'))
      .toThrow(/每周次数必须在 1 到 7 之间/);
  });

  it('timesPerWeek=8 → 每周次数必须在 1 到 7 之间', () => {
    expect(() => parseGoalPlan(withPractice({ timesPerWeek: 8 }), 'x.yaml'))
      .toThrow(/每周次数必须在 1 到 7 之间/);
  });
});

// ─── 链接 ─────────────────────────────────────────────────────────────────────

describe('parseGoalPlan: 链接', () => {
  it('超过 3 个链接 → 每个阶段最多 3 个参考链接', () => {
    const link = { label: '链接', url: 'https://example.com' };
    expect(() => parseGoalPlan(withStage({ links: [link, link, link, link] }), 'x.yaml'))
      .toThrow(/每个阶段最多 3 个参考链接/);
  });

  it('链接用 http:// → 链接必须以 https:// 开头', () => {
    expect(() => parseGoalPlan(withStage({ links: [{ label: '测试链接', url: 'http://example.com' }] }), 'x.yaml'))
      .toThrow(/链接必须以 https:\/\/ 开头/);
  });
});

// ─── 一份不合格不影响其他方案 ─────────────────────────────────────────────────

describe('loadGoalPlans', () => {
  it('一份不合格不影响其他方案', () => {
    const dir = mkdtempSync(join(tmpdir(), 'goal-plans-test-'));
    const good = { ...validZh, id: 'plan-good-one' };
    const bad = { ...validZh, id: 'plan-bad-one', stages: [{
      ...validZh.stages[0],
      practices: [{ ...validZh.stages[0].practices[0], title: '这个标题超过二十个字啊这里超过二十个字了吧' }],
    }] };
    writeFileSync(join(dir, 'plan-good-one.yaml'), yaml.dump(good));
    writeFileSync(join(dir, 'plan-bad-one.yaml'), yaml.dump(bad));
    const logger = { error: vi.fn() };
    const plans = loadGoalPlans(dir, logger);
    expect(plans).toHaveLength(1);
    expect(plans[0].id).toBe('plan-good-one');
    expect(logger.error).toHaveBeenCalledOnce();
    expect(logger.error.mock.calls[0][0]).toContain('plan-bad-one.yaml');
    expect(logger.error.mock.calls[0][0]).toContain('任务标题超过 20 个字');
  });

  it('编号重复时后一个被跳过', () => {
    const dir = mkdtempSync(join(tmpdir(), 'goal-plans-dup-'));
    const p1 = { ...validZh, id: 'plan-dup-id' };
    writeFileSync(join(dir, 'a-plan-dup-id.yaml'), yaml.dump(p1));
    writeFileSync(join(dir, 'b-plan-dup-id.yaml'), yaml.dump(p1));
    const logger = { error: vi.fn() };
    const plans = loadGoalPlans(dir, logger);
    expect(plans).toHaveLength(1);
    expect(logger.error).toHaveBeenCalled();
  });

  it('加载 GOAL_PLANS_DIR 下全部方案文件，都合格', () => {
    const logger = { error: vi.fn() };
    const plans = loadGoalPlans(GOAL_PLANS_DIR, logger);
    expect(logger.error).not.toHaveBeenCalled();
    // 至少 0 份（Task 4.1 加入 expression-12w 后会是 1 份）
  });

  it('对照 practice-codes.lock，锁里的每个代号在对应方案里都还在', () => {
    const lockPath = join(GOAL_PLANS_DIR, 'practice-codes.lock');
    if (!existsSync(lockPath)) return; // Task 4.1 之前跳过
    const logger = { error: vi.fn() };
    const plans = loadGoalPlans(GOAL_PLANS_DIR, logger);
    const planMap = new Map(plans.map(p => [p.id, p]));
    const lines = readFileSync(lockPath, 'utf8').trim().split('\n').filter(Boolean);
    for (const line of lines) {
      const [planId, code] = line.split(' ');
      const plan = planMap.get(planId);
      expect(plan, `锁文件中方案 ${planId} 不存在`).toBeDefined();
      const allCodes = plan!.stages.flatMap(s => s.practices.map(p => p.code));
      expect(allCodes, `方案 ${planId} 中找不到练习代号 ${code}`).toContain(code);
    }
  });
});
