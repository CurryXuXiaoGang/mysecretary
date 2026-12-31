import { join } from 'path';
import { readdirSync, readFileSync } from 'fs';
import * as yaml from 'js-yaml';  // 与 app.module.ts 的写法一致
import { z } from 'zod';
import type { Language } from '../../i18n/language';
import { timesPerWeek } from './plan-schedule';

export interface GoalPlanPractice {
  code: string;
  title: string;
  minutes: number;
  timesPerWeek: number;
  howTo: string;
}

export interface GoalPlanLink {
  label: string;
  url: string;
}

export interface GoalPlanStage {
  name: string;
  weeks: number;
  outcome: string;
  practices: GoalPlanPractice[];
  links: GoalPlanLink[];
}

export interface GoalPlanQuestion {
  text: string;
  options: string[];
}

export interface GoalPlan {
  id: string;
  language: Language;
  name: string;
  icon: { glyph: string; color: string };
  intro: string;
  description: string;
  fitFor: string[];
  notFitFor: string[];
  questions: GoalPlanQuestion[];
  startRule: string;
  stages: GoalPlanStage[];
}

export class GoalPlanFileError extends Error {
  constructor(readonly fileName: string, readonly reason: string) {
    super(`方案文件 ${fileName} 不合格：${reason}`);
    this.name = 'GoalPlanFileError';
  }
}

const PLAN_ID_RE = /^plan-[a-z0-9-]{1,35}$/;
const HAN_RE = /^[一-鿿]$/;
const EN_GLYPH_RE = /^[A-Z]{1,2}$/;
const COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const CODE_RE = /^[a-z0-9-]{1,40}$/;

const practiceSchema = z.object({
  code: z.string().regex(CODE_RE, '练习代号格式不合格'),
  title: z.string(),
  minutes: z.number().int(),
  timesPerWeek: z.number().int(),
  howTo: z.string(),
});

const linkSchema = z.object({
  label: z.string(),
  url: z.string(),
});

const stageSchema = z.object({
  name: z.string(),
  weeks: z.number().int(),
  outcome: z.string(),
  practices: z.array(practiceSchema),
  links: z.array(linkSchema),
});

// 使用 z.string() 而非 z.enum 以便在 superRefine 中产生中文错误信息
const baseSchema = z.object({
  id: z.string(),
  language: z.string(),
  name: z.string(),
  icon: z.object({ glyph: z.string(), color: z.string() }),
  intro: z.string(),
  description: z.string(),
  fitFor: z.array(z.string()),
  notFitFor: z.array(z.string()),
  questions: z.array(z.object({ text: z.string(), options: z.array(z.string()) })),
  startRule: z.string(),
  stages: z.array(stageSchema),
});

export const goalPlanFileSchema: z.ZodType<GoalPlan> = baseSchema.superRefine((plan, ctx) => {
  const addIssue = (message: string) =>
    ctx.addIssue({ code: z.ZodIssueCode.custom, message });

  // 编号
  if (!PLAN_ID_RE.test(plan.id)) {
    addIssue('编号格式不合格：必须以 plan- 开头，只含小写字母、数字和连字符，不超过 40 个字符');
    return;
  }

  // 语言
  const lang = plan.language;
  if (lang !== 'zh' && lang !== 'en') {
    addIssue('语言必须是 zh 或 en');
    return;
  }

  // 图标
  if (lang === 'zh' && !HAN_RE.test(plan.icon.glyph)) {
    addIssue('中文图标必须是一个汉字');
  }
  if (lang === 'en' && !EN_GLYPH_RE.test(plan.icon.glyph)) {
    addIssue('英文图标必须是一到两个大写拉丁字母');
  }

  // 颜色
  if (!COLOR_RE.test(plan.icon.color)) {
    addIssue('颜色格式不合格：必须是 #RRGGBB 格式');
  }

  // 简介长度
  if (lang === 'zh' && plan.intro.length > 30) {
    addIssue(`中文简介超过 30 个字（当前 ${plan.intro.length} 个字）`);
  }
  if (lang === 'en' && plan.intro.length > 80) {
    addIssue(`英文简介超过 80 个字符（当前 ${plan.intro.length} 个字符）`);
  }

  // 问题数量
  if (plan.questions.length > 2) {
    addIssue('问题最多 2 个');
  }
  for (const q of plan.questions) {
    if (q.options.length < 2 || q.options.length > 4) {
      addIssue('每个问题的选项在 2 到 4 个之间');
    }
  }

  // 阶段数
  if (plan.stages.length < 1 || plan.stages.length > 6) {
    addIssue('阶段数必须在 1 到 6 之间');
    return;
  }

  // 总周数
  const totalWeeks = plan.stages.reduce((s, st) => s + st.weeks, 0);
  if (totalWeeks > 52) {
    addIssue(`所有阶段周数之和不能超过 52 周（当前 ${totalWeeks} 周）`);
  }

  const allCodes = new Set<string>();
  for (const stage of plan.stages) {
    // 每阶段周数
    if (stage.weeks < 1 || stage.weeks > 12) {
      addIssue('每个阶段的持续周数必须在 1 到 12 之间');
    }
    // 练习数
    if (stage.practices.length < 1 || stage.practices.length > 3) {
      addIssue('每个阶段的练习数必须在 1 到 3 之间');
    }
    for (const p of stage.practices) {
      // 代号唯一（格式已在 practiceSchema 中检查）
      if (allCodes.has(p.code)) {
        addIssue(`练习代号重复：${p.code}`);
      }
      allCodes.add(p.code);
      // 标题长度
      if (p.title.length > 20) {
        addIssue('任务标题超过 20 个字');
      }
      // howTo 长度
      if (p.howTo.length > 150) {
        addIssue('做法超过 150 个字');
      }
      // 时长
      if (p.minutes < 5 || p.minutes > 120) {
        addIssue('每次时长必须在 5 到 120 分钟之间');
      }
      // 每周次数
      if (p.timesPerWeek < 1 || p.timesPerWeek > 7) {
        addIssue('每周次数必须在 1 到 7 之间');
      }
    }
    // 一天只排一次，加起来超过 7 次就排不下
    if (timesPerWeek(stage) > 7) {
      addIssue('每个阶段每周合计不能超过 7 次');
    }
    // 链接数
    if (stage.links.length > 3) {
      addIssue('每个阶段最多 3 个参考链接');
    }
    for (const l of stage.links) {
      if (!l.url.startsWith('https://')) {
        addIssue('链接必须以 https:// 开头');
      }
    }
  }
}) as z.ZodType<GoalPlan>;

export function parseGoalPlan(raw: unknown, fileName: string): GoalPlan {
  const result = goalPlanFileSchema.safeParse(raw);
  if (!result.success) {
    const reason = result.error.issues[0]?.message ?? '格式不合格';
    throw new GoalPlanFileError(fileName, reason);
  }
  return result.data as GoalPlan;
}

export const GOAL_PLANS_DIR: string = join(__dirname, 'plans');

export function loadGoalPlans(dir: string, logger: { error(msg: string): void }): GoalPlan[] {
  let files: string[];
  try {
    files = readdirSync(dir).filter(f => f.endsWith('.yaml')).sort();
  } catch {
    return [];
  }
  const plans: GoalPlan[] = [];
  const seenIds = new Set<string>();
  for (const fileName of files) {
    try {
      const raw = yaml.load(readFileSync(join(dir, fileName), 'utf8'));
      const plan = parseGoalPlan(raw, fileName);
      if (seenIds.has(plan.id)) {
        logger.error(`方案文件 ${fileName} 不合格：编号 ${plan.id} 重复，跳过`);
        continue;
      }
      seenIds.add(plan.id);
      plans.push(plan);
    } catch (err) {
      if (err instanceof GoalPlanFileError) {
        logger.error(`方案文件 ${err.fileName} 不合格：${err.reason}`);
      } else {
        logger.error(`方案文件 ${fileName} 读取失败：${(err as Error).message}`);
      }
    }
  }
  return plans;
}
