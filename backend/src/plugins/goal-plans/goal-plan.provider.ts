import type { EntityManager } from 'typeorm';
import { z } from 'zod';
import type {
  PluginProvider, PluginManifest, PluginCapability, PluginUserContext,
  PluginActionRequest, PluginAudience,
} from '../plugin.types';
import type { GoalPlan } from './plan-file';
import type { PracticePlan } from './practice-plan';
import { GOAL_PLAN_TEXTS, formatStageTitle, same } from './goal-plan.texts';
import { planPageBlocks, planStageCards, planStagesForModel } from './plan-pages';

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
  readonly practicePlan: PracticePlan;

  constructor(readonly plan: GoalPlan) {
    this.practicePlan = plan;
    const texts = GOAL_PLAN_TEXTS[plan.language];
    const descText = buildDescription(plan);

    this.manifest = {
      id: plan.id,
      kind: 'plan',
      singleLanguage: plan.language,
      needsAccount: false,
      hasDailyCard: false,
      hasPlan: true,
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
        description: { zh: GOAL_PLAN_TEXTS.zh.viewPlanDescription, en: GOAL_PLAN_TEXTS.en.viewPlanDescription },
        changesData: false,
        schema: z.object({}),
        invoke: async (ctx: PluginUserContext): Promise<{ result: Record<string, unknown>; card?: unknown }> => {
          return this._invokeViewPlan(ctx);
        },
      },
    ];
  }

  private _invokeViewPlan(_ctx: PluginUserContext): { result: Record<string, unknown>; card?: unknown } {
    const { plan } = this;

    const result: Record<string, unknown> = {
      planId: plan.id,
      name: plan.name,
      startRule: plan.startRule,
      questions: plan.questions.map(q => ({ text: q.text, options: q.options })),
      stages: planStagesForModel(plan).map((s, i) => ({ ...s, links: plan.stages[i].links.map(l => ({ label: l.label, url: l.url })) })),
    };

    // 阶段卡片
    const card = {
      title: plan.name,
      blocks: [{ type: 'card_list', items: planStageCards(plan, false) }],
    };

    return { result, card };
  }

  isAvailableTo(audience: PluginAudience): boolean {
    // 界面语言只决定没用过的人能看到哪些方案
    return audience.language === this.plan.language || audience.usedPluginIds?.has(this.plan.id) === true;
  }

  async getPage(ctx: PluginUserContext, name: string): Promise<unknown> {
    if (name !== 'home') {
      return {
        title: this.plan.name,
        blocks: [{ type: 'empty', title: '页面不存在' }],
      };
    }
    const { plan } = this;
    const lang = plan.language;
    const blocks: unknown[] = [];

    // 1. 简介
    blocks.push({ type: 'text', text: plan.intro });

    // 2. 怎么开始
    blocks.push({ type: 'section', title: lang === 'zh' ? '怎么开始' : 'How to start' });
    blocks.push({ type: 'text', text: plan.description });

    // 3. 各阶段
    blocks.push(...planPageBlocks(plan));

    // 4. 适合谁 / 不适合谁
    blocks.push({ type: 'section', title: lang === 'zh' ? '适合谁' : 'Good for' });
    blocks.push({ type: 'text', text: plan.fitFor.map(f => `• ${f}`).join('\n') });
    blocks.push({ type: 'section', title: lang === 'zh' ? '不适合谁' : 'Not for' });
    blocks.push({ type: 'text', text: plan.notFitFor.map(f => `• ${f}`).join('\n') });

    return { title: plan.name, blocks };
  }

  async handleAction(_ctx: PluginUserContext, _req: PluginActionRequest): Promise<unknown> {
    return {};
  }

  async onUninstall(_userId: string, _manager: EntityManager): Promise<void> {
    // 什么都不做
  }
}
