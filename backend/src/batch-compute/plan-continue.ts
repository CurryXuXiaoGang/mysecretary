// 夜里照说好的日子接着排练习（规格 planning/nightly-batch 同名一条）：哪天几点都由程序算，不调用模型
import { addDays, clockIn } from '../common/clock.util';
import { dateToCN } from '../common/date.util';
import { dailyHours, endByUser, layOut, planEndDate, planWeeks } from '../plugins/goal-plans/plan-schedule';
import { practiceRow } from '../plugins/goal-plans/plan-tasks';
import type { PracticePlan } from '../plugins/goal-plans/practice-plan';
import type { PluginProvider } from '../plugins/plugin.types';
import type { MinePluginRow } from '../plugins/recipes/user-plugins.service';
import type { Task } from '../tasks/entities/task.entity';
import type { TaskPlanService } from '../tasks/task-plan.service';
import type { User } from '../users/entities/user.entity';

export type PlanState = { kind: 'ready'; plan: PracticePlan } | { kind: 'notInstalled' } | { kind: 'gone' } | { kind: 'broken' };

/** 目标记着的那份计划现在怎么样。u- 开头的：删掉了、里面没有计划了是 gone，读不出来是 broken */
export function planStateOf(
  planId: string, installed: ReadonlySet<string>, official: PluginProvider[], mine: MinePluginRow[], market: PluginProvider[] = [],
): PlanState {
  // 市场的：审核下架、作者注销、新版去掉了计划，拿到的都没有计划。这时既不接着排，也不当普通目标交给模型去拆
  if (planId.startsWith('m-')) {
    const plan = market.find((p) => p.manifest.id === planId)?.practicePlan;
    if (!plan) return { kind: 'gone' };
    return installed.has(planId) ? { kind: 'ready', plan } : { kind: 'notInstalled' };
  }
  if (!planId.startsWith('u-')) {
    const plan = official.find((p) => p.manifest.id === planId)?.practicePlan;
    return plan && installed.has(planId) ? { kind: 'ready', plan } : { kind: 'notInstalled' };
  }
  const row = mine.find((r) => r.id === planId);
  if (!row || (row.provider && !row.provider.practicePlan)) return { kind: 'gone' };
  // 卸载了就按普通目标排，用不着读它，所以先于读不出来
  if (!installed.has(planId)) return { kind: 'notInstalled' };
  return row.provider ? { kind: 'ready', plan: row.provider.practicePlan } : { kind: 'broken' };
}

/** 接着排到 windowEnd；返回新建几条 */
export function continueGoal(goal: Task, plan: PracticePlan, user: User, windowEnd: string, plans: TaskPlanService, now: Date): Promise<number> {
  const timezone = user.timezone || 'Asia/Shanghai';
  const today = dateToCN(now, timezone), clock = clockIn(now, timezone);
  return plans.extend(user.id, goal.id, { from: today, to: windowEnd, today, clock }, ({ goal: current, busy, taken }) => {
    const { title, periodStart, planStartStage, planStartedOn, planSchedule: agreed } = current;
    const weeks = planWeeks(plan, planStartStage);
    const planEnd = planEndDate(planStartedOn, weeks), userEnd = endByUser(current), periodEnd = userEnd ?? planEnd;
    // 计划改短了：起步的那一段没有了，或者照新的算已经练完。目标也不动，以后改长了、说重新排时还接得上
    if (weeks === 0 || periodEnd < today) return null;

    // 窗口、计划、用户说的最后一天，排到最早的那个为止，也只记到这一天：以后计划加长、最后一天推后，多出来的日子才排得上
    const to = [windowEnd, planEnd, periodEnd].sort()[0];
    const next = addDays(agreed.through, 1);
    const { sessions } = layOut(plan, planStartStage, agreed, planStartedOn, {
      from: next > today ? next : today, to, today, clock, busy, taken, hours: dailyHours(user),
    });
    return {
      goal: {
        title, periodStart, planStartStage, planStartedOn, periodEnd,
        // 约好晚点重新开始的，可能已经排到窗口以外：排到哪天只往后推
        planSchedule: { ...agreed, through: to > agreed.through ? to : agreed.through, weeks: userEnd ? agreed.weeks : weeks },
      },
      rows: sessions.map((session) => practiceRow(plan, session)),
    };
  });
}
