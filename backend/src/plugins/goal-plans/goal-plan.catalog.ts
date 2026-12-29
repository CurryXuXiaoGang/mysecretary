import { Injectable, Inject } from '@nestjs/common';
import type { GoalPlan } from './plan-file';
import { PluginInstallationsService } from '../plugin-installations.service';
import type { PluginAudience } from '../plugin.types';

export const GOAL_PLANS = Symbol('GOAL_PLANS');

@Injectable()
export class GoalPlanCatalog {
  private readonly planMap: Map<string, GoalPlan>;

  constructor(
    @Inject(GOAL_PLANS) plans: GoalPlan[],
    private readonly installations: PluginInstallationsService,
  ) {
    this.planMap = new Map(plans.map(p => [p.id, p]));
  }

  get(id: string): GoalPlan | undefined { return this.planMap.get(id); }
  all(): GoalPlan[] { return [...this.planMap.values()]; }

  async usableFor(planId: string, audience: PluginAudience): Promise<GoalPlan | null> {
    // 装着就能用，不比较语言：用户换界面语言后，原方案照常按原语言内容走
    const plan = this.get(planId);
    if (!plan) return null;
    const installed = await this.installations.isInstalled(audience.userId, planId);
    return installed ? plan : null;
  }
}
