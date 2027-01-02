import { IsIn, IsObject, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import type { Language } from '../i18n/language';
import { t } from '../i18n/messages';
import { pick, type ConnectionStatus, type PluginKind, type PluginManifest, type PluginReminder } from './plugin.types';
import type { RECIPE_LIMITS } from './recipes/recipe-package';
import type { RecipeScene } from './recipes/recipe-preview';
import { scheduleText } from './recipes/recipe-remind';
import type { RecipePurpose } from './recipes/recipe-purposes';
import type { AppConnectView } from './plugin-app.service';

export type PluginSummaryDto = {
  id: string; name: string; icon: { glyph: string; color: string }; intro: string;
  needsAccount: boolean; hasDailyCard: boolean; installed: boolean;
  serviceName: string | null;
  connection: ConnectionStatus | null;
  kind: PluginKind;
  /** 当前用户自己建的插件 */
  mine: boolean;
  /** 自建插件的插件包读不出来，要编辑改好 */
  needsFix: boolean;
  /** 到点提醒，App 按它在手机上安排通知；schedule 是写好的"每天 21:00"。没有设的是 null */
  reminder: (PluginReminder & { schedule: string }) | null;
  /** 有练习计划。类别不一定是 plan：自建插件还有别的积木时类别是 recipe */
  hasPlan: boolean;
  /** 市场插件的作者名；别的插件没有这个键 */
  authorName?: string;
  /** 移出名单了，只能断开、卸载、删除；别的插件没有这个键 */
  unavailable?: true;
};

export type PluginDetailDto = PluginSummaryDto & {
  market?: PluginManifest['market'];
  description: string; dataLocation: string; willDo: string[]; cannotDo: string[];
  /** 想开始练时对秘书说的话，详情页的「开始练」把它写进输入框；没有的是 null */
  planStart: string | null;
  /** 填密钥连接的插件：去哪里拿、分几步、输入框叫什么。别的插件是 null */
  keyGuide: { url: string; steps: string[]; label: string } | null;
  /** 让用户建自己应用的两步连接；别的插件、老连接是 null */
  appConnect: AppConnectView | null;
};

type SummaryExtra = {
  serviceName: string | null; connection: ConnectionStatus | null; mine?: boolean;
  keyGuide?: PluginDetailDto['keyGuide'];
  appConnect?: AppConnectView | null;
};

export function toSummary(
  m: PluginManifest,
  installed: boolean,
  language: Language,
  extra?: SummaryExtra,
): PluginSummaryDto {
  return {
    id: m.id,
    name: pick(m.name, language),
    icon: { glyph: pick(m.icon.glyph, language), color: m.icon.color },
    intro: pick(m.intro, language),
    needsAccount: m.needsAccount,
    hasDailyCard: m.hasDailyCard,
    installed,
    serviceName: extra?.serviceName ?? null,
    connection: extra?.connection ?? null,
    kind: m.kind ?? 'plugin',
    mine: extra?.mine ?? false,
    needsFix: false,
    reminder: m.reminder ? { ...m.reminder, schedule: scheduleText(m.reminder, language) } : null,
    hasPlan: m.hasPlan ?? false,
    ...(m.market ? { authorName: m.market.authorName } : {}),
    ...(m.unavailable ? { unavailable: true as const } : {}),
  };
}

export function toDetail(
  m: PluginManifest,
  installed: boolean,
  language: Language,
  extra?: SummaryExtra,
): PluginDetailDto {
  return {
    ...toSummary(m, installed, language, extra),
    description: pick(m.description, language),
    dataLocation: pick(m.dataLocation, language),
    willDo: m.willDo.map((x) => pick(x, language)),
    cannotDo: m.cannotDo.map((x) => pick(x, language)),
    planStart: m.planStart ?? null,
    keyGuide: extra?.keyGuide ?? null,
    appConnect: extra?.appConnect ?? null,
    ...(m.market ? { market: m.market } : {}),
  };
}

/** 读不出来的自建插件在目录里的样子：名字、图标、简介能从原数据读出字符串就用，读不出来时用占位 */
export function brokenSummary(id: string, raw: unknown, installed: boolean, language: Language): PluginSummaryDto {
  const pkg = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const icon = (typeof pkg.icon === 'object' && pkg.icon !== null ? pkg.icon : {}) as Record<string, unknown>;
  const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
  return {
    id,
    name: str(pkg.name) ?? t('recipe.brokenName', {}, language),
    icon: { glyph: str(icon.glyph) ?? '?', color: str(icon.color) ?? '#4B5563' },
    intro: str(pkg.intro) ?? '',
    needsAccount: false,
    hasDailyCard: false,
    installed,
    serviceName: null,
    connection: null,
    kind: 'recipe',
    mine: true,
    needsFix: true,
    reminder: null,
    hasPlan: false,
  };
}

/** POST /plugins/mine/preview：建好以后的样子，按用户会遇到的场合排 */
export interface RecipePreviewDto {
  scenes: RecipeScene[];
}

/** POST /plugins/mine/try：试写一次。长度在服务里按 RECIPE_LIMITS 查，好给出大白话的原因 */
export class RecipeTryDto {
  /** write：帮我写东西；daily：每天给我一条，由 AI 现写（没有材料） */
  @IsIn(['write', 'daily'])
  mode!: 'write' | 'daily';

  @IsString()
  prompt!: string;

  @IsOptional() @IsString()
  material?: string;

  /** 插件自己的语言，不写就是界面语言：在英文界面编辑中文插件时，试出来的才和真的用起来一样 */
  @IsOptional() @IsIn(['zh', 'en'])
  language?: 'zh' | 'en';
}

/** POST /plugins/mine/plan-draft：按一句话起草练习计划。长度在服务里查，和试写一样 */
export class PlanDraftDto {
  @IsString()
  wish!: string;

  /** 插件的语言：给 AI 的说明用哪一份，写出来就是哪种文字 */
  @IsIn(['zh', 'en'])
  language!: 'zh' | 'en';
}

/** GET /plugins/builder：能不能建、各类用途和例子、颜色和上限（上限只在后端定义一处，表单从这里取） */
export interface BuilderInfoDto {
  canCreate: boolean;
  /** 插件市场对这个账户开不开 */
  market: boolean;
  /** 能不能接外部服务 */
  canRemote: boolean;
  purposes: RecipePurpose[];
  colors: readonly string[];
  limits: typeof RECIPE_LIMITS;
}

export class PluginActionDto {
  @IsString() @Length(1, 64)
  action!: string;

  // 字节大小（≤ 4 KB）在控制器层校验（Task 1.5 实现）
  @IsOptional() @IsObject()
  payload?: Record<string, unknown>;

  @IsOptional() @IsString() @MaxLength(2000)
  text?: string;
}
