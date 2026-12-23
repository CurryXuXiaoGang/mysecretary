import type { EntityManager } from 'typeorm';
import { z } from 'zod';
import type {
  PluginProvider, PluginManifest, PluginCapability, PluginUserContext,
  PluginActionRequest, PluginAudience,
} from '../plugin.types';
import type { GoalPlan } from './plan-file';
import { GOAL_PLAN_TEXTS, formatStageTitle, same } from './goal-plan.texts';

function buildDescription(plan: GoalPlan): string {
  let cumulativeWeeks = 0;
  const stageLines = plan.stages.map(s => {
    const from = cumulativeWeeks + 1;
    const to = cumulativeWeeks + s.weeks;
    cumulativeWeeks = to;
    return `- ${formatStageTitle(from, to, s.name, plan.language)}`;
  }).join('\n');

  if (plan.language === 'zh') {
    return [
      plan.description,
      '',
      '适合谁：',
      plan.fitFor.map(f => `- ${f}`).join('\n'),
      '',
      '不适合谁：',
      plan.notFitFor.map(f => `- ${f}`).join('\n'),
      '',
      '阶段：',
      stageLines,
    ].join('\n');
  }
  return [
    plan.description,
    '',
    'Good for:',
    plan.fitFor.map(f => `- ${f}`).join('\n'),
    '',
    'Not for:',
    plan.notFitFor.map(f => `- ${f}`).join('\n'),
    '',
    'Stages:',
    stageLines,
  ].join('\n');
}

export class GoalPlanProvider implements PluginProvider {
  readonly manifest: PluginManifest;
  readonly capabilities: PluginCapability[];

  constructor(readonly plan: GoalPlan) {
    const texts = GOAL_PLAN_TEXTS[plan.language];
    const descText = buildDescription(plan);

    this.manifest = {
      id: plan.id,
      kind: 'plan',
      singleLanguage: plan.language,
      needsAccount: false,
      hasDailyCard: false,
      name: same(plan.name),
      icon: { glyph: same(plan.icon.glyph), color: plan.icon.color },
      intro: same(plan.intro),
      description: same(descText),
      dataLocation: same(texts.dataLocation),
      willDo: texts.willDo.map(same),
      cannotDo: texts.cannotDo.map(same),
    };

    this.capabilities = [
      {
        name: 'view_plan',
        description: same(texts.viewPlanDescription),
        changesData: false,
        schema: z.object({}),
        invoke: async (ctx: PluginUserContext): Promise<{ result: Record<string, unknown>; card?: unknown }> => {
          return this._invokeViewPlan(ctx);
        },
      },
    ];
  }

  private _invokeViewPlan(_ctx: PluginUserContext): { result: Record<string, unknown>; card?: unknown } {
    // 在 Task 3.4 实现；此处先返回空占位，让测试在 3.4 步骤前失败
    throw new Error('view_plan not yet implemented');
  }

  isAvailableTo(audience: PluginAudience): boolean {
    return audience.language === this.plan.language;
  }

  async getPage(ctx: PluginUserContext, name: string): Promise<unknown> {
    // 在 Task 3.3 实现；此处先返回 empty 页
    return {
      title: this.plan.name,
      blocks: [{ type: 'empty', title: name === 'home' ? '' : '页面不存在' }],
    };
  }

  async handleAction(_ctx: PluginUserContext, _req: PluginActionRequest): Promise<unknown> {
    return {};
  }

  async onUninstall(_userId: string, _manager: EntityManager): Promise<void> {
    // 什么都不做
  }
}
