import type { EntityManager } from 'typeorm';
import { z } from 'zod';
import type {
  PluginProvider, PluginManifest, PluginCapability, PluginUserContext,
  PluginActionRequest, PluginAudience,
} from '../plugin.types';
import type { GoalPlan, GoalPlanStage } from './plan-file';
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
    const lang = plan.language;

    let cumulativeWeeks = 0;
    const stages = plan.stages.map((s, i) => {
      const weekFrom = cumulativeWeeks + 1;
      const weekTo = cumulativeWeeks + s.weeks;
      cumulativeWeeks = weekTo;
      return {
        index: i + 1,
        name: s.name,
        weeks: s.weeks,
        weekFrom,
        weekTo,
        outcome: s.outcome,
        practices: s.practices.map(p => ({
          code: p.code, title: p.title, minutes: p.minutes,
          timesPerWeek: p.timesPerWeek, howTo: p.howTo,
        })),
        links: s.links.map(l => ({ label: l.label, url: l.url })),
      };
    });

    const result: Record<string, unknown> = {
      planId: plan.id,
      name: plan.name,
      startRule: plan.startRule,
      questions: plan.questions.map(q => ({ text: q.text, options: q.options })),
      stages,
    };

    // 阶段卡片
    const cardItems = stages.map(s => {
      const practiceLines = s.practices.map(p =>
        lang === 'zh'
          ? `${p.title}：每周 ${p.timesPerWeek} 次，每次 ${p.minutes} 分钟`
          : `${p.title}: ${p.timesPerWeek}× a week, ${p.minutes} min`,
      ).join('\n');
      return {
        title: formatStageTitle(s.weekFrom, s.weekTo, s.name, lang),
        body: practiceLines,
      };
    });
    const card = {
      title: plan.name,
      blocks: [{ type: 'card_list', items: cardItems }],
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
    let cumulativeWeeks = 0;
    for (const stage of plan.stages) {
      const weekFrom = cumulativeWeeks + 1;
      const weekTo = cumulativeWeeks + stage.weeks;
      cumulativeWeeks = weekTo;

      // 阶段标题 section
      blocks.push({ type: 'section', title: formatStageTitle(weekFrom, weekTo, stage.name, lang) });

      // 练习 card_list
      const practiceBody = (p: GoalPlanStage['practices'][0]) =>
        lang === 'zh'
          ? `每周 ${p.timesPerWeek} 次，每次 ${p.minutes} 分钟\n${p.howTo}`
          : `${p.timesPerWeek}× a week, ${p.minutes} min\n${p.howTo}`;
      blocks.push({
        type: 'card_list',
        items: stage.practices.map(p => ({ title: p.title, body: practiceBody(p) })),
      });

      // 结束标准
      blocks.push({ type: 'text', text: stage.outcome });

      // 参考链接（如果有）
      if (stage.links.length > 0) {
        blocks.push({
          type: 'card_list',
          items: stage.links.map(l => ({ title: l.label, link: { url: l.url } })),
        });
      }
    }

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
