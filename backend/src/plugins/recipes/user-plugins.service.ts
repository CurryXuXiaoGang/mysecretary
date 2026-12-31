// backend/src/plugins/recipes/user-plugins.service.ts
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { DataSource, Repository } from 'typeorm';
// Nest 按构造函数参数的类型注入，这几个类必须值导入，不能写成 import type
import { AnalyticsService } from '../../analytics/analytics.service';
import { CreditService } from '../../billing/credit.service';
import { PluginInstallationsService } from '../plugin-installations.service';
import { TestAccountOwners } from '../../test-account/test-account-owners';
import type { User } from '../../users/entities/user.entity';
import type { Language } from '../../i18n/language';
import { t, type MessageKey } from '../../i18n/messages';
import { dateToCN } from '../../common/date.util';
import { errorKind } from '../../common/error.util';
import { dailyHours } from '../goal-plans/plan-schedule';
import { validateProviders } from '../plugin-registry';
import type { PlanDraftDto, RecipePreviewDto, RecipeTryDto } from '../plugins.dto';
import { UserPlugin } from './entities/user-plugin.entity';
import { PluginNotFoundError } from '../plugin-errors';
import { delistBySource } from '../market/market-store';
import {
  assignFieldKeys, checkRecipePackage, newRecipeId, RECIPE_LIMITS, withoutGeneratedWhen,
  type RecipeCheck, type RecipeField, type RecipeIssue, type RecipePackage,
} from './recipe-package';
import { purposeOf } from './recipe-purposes';
import { previewScenes } from './recipe-preview';
import { RecipeProvider } from './recipe.provider';
import { RecipeRecordsService } from './recipe-records.service';
import { RECIPE_CHAT_MODEL, runAuthorPrompt, type AuthorPromptOutput, type RecipeModel } from './recipe-model';
import { draftPlan, type PlanDraft, type PlanDraftError } from './plan-draft';

/** provider 为 null 表示插件包读不出来（检查不合格） */
export interface MinePluginRow { id: string; provider: RecipeProvider | null; raw: unknown }

export class RecipeForbiddenError extends Error {
  constructor() { super('不在自建插件白名单里'); this.name = 'RecipeForbiddenError'; }
}

export class RecipeInvalidError extends Error {
  constructor(readonly issues: RecipeIssue[]) {
    super(issues[0]?.reason ?? '插件包不合格');
    this.name = 'RecipeInvalidError';
  }
}

/** 试写、起草时点数不够 */
export class RecipeNoCreditsError extends Error {
  constructor() { super('点数不够'); this.name = 'RecipeNoCreditsError'; }
}

/** 试写时模型没写出来（出错、25 秒超时、写了空的） */
export class RecipeTryFailedError extends Error {
  constructor() { super('试写失败'); this.name = 'RecipeTryFailedError'; }
}

/** 插件包里写的语言；读不出来时为 null */
function languageOf(raw: unknown): Language | null {
  const lang = (raw as { language?: unknown } | null)?.language;
  return lang === 'zh' || lang === 'en' ? lang : null;
}

/** 编辑时先按旧字段认 key：带着旧 key 的保留，新字段分配旧字段没用过的 key；字段列表形状不对时原样交给检查去报错 */
function withAssignedKeys(raw: unknown, oldFields: Array<{ key: string }>): unknown {
  if (typeof raw !== 'object' || raw === null) return raw;
  const record = (raw as { record?: unknown }).record as { fields?: unknown } | undefined;
  const fields = record?.fields;
  if (!Array.isArray(fields) || !fields.every(f => typeof f === 'object' && f !== null)) return raw;
  return { ...raw, record: { ...record, fields: assignFieldKeys(fields as Array<{ key?: string }>, oldFields) } };
}

/** 整体不合格的插件包，也尽量认出它原来有哪几项（只要编号） */
function fieldKeysOf(raw: unknown): Array<{ key: string }> {
  const fields = (raw as { record?: { fields?: unknown } | null } | null)?.record?.fields;
  return Array.isArray(fields) ? fields.filter(f => typeof (f as { key?: unknown } | null)?.key === 'string') : [];
}

/** 记录本里已经有记录时：旧字段不能删、不能改类型；选项字段的旧选项都要还在（只能加） */
export function lockedFieldIssues(oldFields: RecipeField[], newFields: RecipeField[], language: Language): RecipeIssue[] {
  const issues: RecipeIssue[] = [];
  for (const old of oldFields) {
    const i = newFields.findIndex(f => f.key === old.key);
    if (i < 0) {
      issues.push({ path: 'record.fields', reason: t('recipe.invalid.fieldLocked', { label: old.label }, language) });
    } else if (newFields[i].type !== old.type) {
      issues.push({ path: `record.fields.${i}.type`, reason: t('recipe.invalid.fieldLocked', { label: newFields[i].label }, language) });
    } else if (old.type === 'choice' && !(old.options ?? []).every(o => (newFields[i].options ?? []).includes(o))) {
      issues.push({ path: `record.fields.${i}.options`, reason: t('recipe.invalid.optionLocked', { label: newFields[i].label }, language) });
    }
  }
  return issues;
}

@Injectable()
export class UserPluginsService {
  private readonly logger = new Logger(UserPluginsService.name);

  constructor(
    @InjectRepository(UserPlugin) private readonly repo: Repository<UserPlugin>,
    private readonly records: RecipeRecordsService,
    private readonly credits: CreditService,
    @Inject(RECIPE_CHAT_MODEL) private readonly model: RecipeModel,
    private readonly installations: PluginInstallationsService,
    private readonly config: ConfigService,
    private readonly dataSource: DataSource,
    private readonly analytics: AnalyticsService,
    @Optional() private readonly testAccountOwners?: TestAccountOwners,
  ) {}

  // --- Task 4.6：读取 ---

  /** 这个用户的全部自建插件，按建的先后；读不出来的 provider 为 null，并记一条 ERROR，不影响其他插件 */
  async listMine(userId: string): Promise<MinePluginRow[]> {
    const rows = await this.repo.find({ where: { userId }, order: { createdAt: 'ASC' } });
    return rows.map(row => ({ id: row.id, provider: this.build(row), raw: row.package }));
  }

  async providersFor(userId: string): Promise<RecipeProvider[]> {
    return (await this.listMine(userId)).flatMap(r => (r.provider ? [r.provider] : []));
  }

  /** 不是这个用户的、不存在的、读不出来的都返回 null */
  async providerFor(id: string, userId: string): Promise<RecipeProvider | null> {
    const row = await this.repo.findOneBy({ id, userId });
    return row ? this.build(row) : null;
  }

  // 检查存着的插件包：语言按包里写的，读不出来按中文。只看合不合格、是哪几项，原因用哪种语言都行
  private check(row: UserPlugin): RecipeCheck {
    return checkRecipePackage(row.package, languageOf(row.package) ?? 'zh', 'zh');
  }

  private build(row: UserPlugin): RecipeProvider | null {
    const check = this.check(row);
    if (!check.ok) {
      // 不写原因："有两项都叫……"这种会带上用户起的名字
      const where = check.issues.map(i => i.path || '整个插件包').join('、');
      this.logger.error(`自建插件 ${row.id} 读不出来：${where}`);
      return null;
    }
    return this.toProvider(row.id, row.userId, check.pkg);
  }

  private toProvider(id: string, ownerId: string, pkg: RecipePackage): RecipeProvider {
    return new RecipeProvider(id, ownerId, pkg, {
      records: this.records,
      credits: this.credits,
      model: this.model,
    });
  }

  // --- Task 6.1：白名单 ---

  /** 配置 user_plugins.allowed_user_ids：编号数组，或 ["*"] 表示所有人；没配时谁都不能建。只管新建、编辑、预览。
   *  测试账户跟着主人走：test_account.owner_user_ids 里有一个人能建，它就能建，自己的编号不用写进名单 */
  canCreate(user: Pick<User, 'id' | 'isTest'>): boolean {
    const ids = (this.config.get<Array<string | number>>('user_plugins.allowed_user_ids') ?? []).map(String);
    if (ids.includes('*') || ids.includes(String(user.id))) return true;
    return user.isTest === true && (this.testAccountOwners?.all() ?? []).some(owner => ids.includes(owner));
  }

  // --- Task 6.2：预览和新建 ---

  /** 按草稿生成"建好以后是这样"：不调模型、不扣点、不写库 */
  async preview(user: User, raw: unknown, language: Language): Promise<RecipePreviewDto> {
    if (!this.canCreate(user)) throw new RecipeForbiddenError();
    const check = checkRecipePackage(raw, language, language);
    if (!check.ok) throw new RecipeInvalidError(check.issues);
    return {
      scenes: await previewScenes(check.pkg, {
        userId: user.id, timezone: user.timezone || 'Asia/Shanghai', language, now: new Date(),
      }, dailyHours(user)),
    };
  }

  /** 试写一次：真的调一次模型并按输出扣点，方式和保存后使用时一样；不保存任何东西 */
  async tryWrite(user: User, dto: RecipeTryDto, language: Language): Promise<{ text: string }> {
    if (!this.canCreate(user)) throw new RecipeForbiddenError();
    const prompt = dto.prompt.trim();
    const material = dto.mode === 'write' ? (dto.material ?? '').trim() : '';
    const invalid = (path: string, key: MessageKey, max = 0) =>
      new RecipeInvalidError([{ path, reason: t(key, { max }, language) }]);
    if (!prompt) throw invalid('prompt', 'recipe.missing.prompt');
    if (prompt.length > RECIPE_LIMITS.prompt) throw invalid('prompt', 'recipe.invalid.prompt', RECIPE_LIMITS.prompt);
    if (material.length > RECIPE_LIMITS.material) throw invalid('material', 'recipe.invalid.material', RECIPE_LIMITS.material);

    if (!(await this.credits.hasBalance(user.id))) throw new RecipeNoCreditsError();
    const today = dateToCN(new Date(), user.timezone || 'Asia/Shanghai');
    let output: AuthorPromptOutput;
    try {
      output = await runAuthorPrompt(this.model, { mode: 'write', prompt, material, today }, dto.language ?? language);
    } catch (err) {
      this.logger.warn(`试写失败 user=${user.id}：${errorKind(err)}`);
      throw new RecipeTryFailedError();
    }
    await this.charge(user.id, output.outputTokens);
    return { text: output.text };
  }

  /** 按一句话起草练习计划：调一次模型并按输出扣点，不保存任何东西；signal 是人走了，走了就停，不扣点 */
  async draftPlan(user: User, dto: PlanDraftDto, language: Language, signal: AbortSignal): Promise<PlanDraft> {
    if (!this.canCreate(user)) throw new RecipeForbiddenError();
    const wish = dto.wish.trim();
    const invalid = (key: MessageKey) =>
      new RecipeInvalidError([{ path: 'wish', reason: t(key, { max: RECIPE_LIMITS.planWish }, language) }]);
    if (!wish) throw invalid('recipe.missing.planWish');
    if (wish.length > RECIPE_LIMITS.planWish) throw invalid('recipe.invalid.planWish');

    if (!(await this.credits.hasBalance(user.id))) throw new RecipeNoCreditsError();
    let output: Awaited<ReturnType<typeof draftPlan>>;
    try {
      output = await draftPlan(this.model, wish, dto.language, signal);
    } catch (err) {
      // 只记种类：用户写的话、模型写回来的都不能进日志。人走了不是出错，不记成 WARN
      const { kind } = err as PlanDraftError;
      this.logger[kind === 'aborted' ? 'log' : 'warn'](`起草计划没成功 user=${user.id}：${kind}`);
      throw err;
    }
    await this.charge(user.id, output.outputTokens);
    return output.draft;
  }

  private async charge(userId: string, outputTokens: number): Promise<void> {
    try {
      await this.credits.consume(userId, outputTokens, 'plugin');
    } catch (err) {
      // 前面只查了余额大于 0：不到 1 点，或者写的时候被别处用掉，扣点时才知道不够
      if ((err as Error).message === 'INSUFFICIENT_CREDITS') throw new RecipeNoCreditsError();
      throw err;
    }
  }

  /** 新建：检查、登记检查、20 个上限、生成编号、写库、装上 */
  async create(user: User, raw: unknown, language: Language): Promise<{ id: string }> {
    if (!this.canCreate(user)) throw new RecipeForbiddenError();
    const check = checkRecipePackage(raw, language, language);
    if (!check.ok) throw new RecipeInvalidError(check.issues);
    if (await this.repo.count({ where: { userId: user.id } }) >= RECIPE_LIMITS.plugins) {
      throw new RecipeInvalidError([{ path: 'plugins', reason: t('recipe.limit', { max: RECIPE_LIMITS.plugins }, language) }]);
    }
    const id = await this.unusedId();
    // 和官方插件同一套登记检查，自建插件编号的 u- 前缀不会被拦（只有 PluginRegistry 的构造函数拦）
    validateProviders([this.toProvider(id, user.id, check.pkg)]);
    await this.repo.insert({ id, userId: user.id, package: check.pkg });
    await this.installations.install(user.id, id);
    const purpose = purposeOf(check.pkg);
    void this.analytics.record(user.id, 'plugin_created', { ...(purpose ? { purpose } : {}), has_reminder: !!check.pkg.remind });
    return { id };
  }

  private async unusedId(): Promise<string> {
    for (let i = 0; i < 5; i++) {
      const id = newRecipeId();
      if (!(await this.repo.findOneBy({ id }))) return id;
    }
    throw new Error('生成插件编号失败');
  }

  // --- Task 6.3：编辑和删除 ---

  /** 编辑用：只有主人能取；读不出来的也给（needsFix），好让用户改好；hasRecords 让表单锁住已有字段 */
  async getPackage(id: string, userId: string): Promise<{ package: unknown; needsFix: boolean; hasRecords: boolean } | null> {
    const row = await this.repo.findOneBy({ id, userId });
    if (!row) return null;
    const hasRecords = (await this.records.bookFor(userId, id).count()) > 0;
    return { package: withoutGeneratedWhen(row.package), needsFix: !this.check(row).ok, hasRecords };
  }

  /** 保存修改：重新检查；有记录时按编辑规则锁字段；编号和安装状态不变；当天的每日缓存靠设置摘要自动作废，这里不删 */
  async update(user: User, id: string, raw: unknown, language: Language): Promise<void> {
    if (!this.canCreate(user)) throw new RecipeForbiddenError();
    const row = await this.repo.findOneBy({ id, userId: user.id });
    if (!row) throw new PluginNotFoundError();
    const old = this.check(row);
    // 保持原插件包的语言；原包读不出语言时用请求语言
    const packageLanguage = old.ok ? old.pkg.language : languageOf(row.package) ?? language;
    // 原包读不出来时不锁字段，才改得好；但还按原来的编号认，旧记录才不会跑到别的名目下
    const oldFields = old.ok ? old.pkg.record?.fields ?? [] : [];
    const check = checkRecipePackage(withAssignedKeys(raw, old.ok ? oldFields : fieldKeysOf(row.package)), packageLanguage, language);
    if (!check.ok) throw new RecipeInvalidError(check.issues);
    if (oldFields.length > 0 && (await this.records.bookFor(user.id, id).count()) > 0) {
      const locked = lockedFieldIssues(oldFields, check.pkg.record?.fields ?? [], language);
      if (locked.length > 0) throw new RecipeInvalidError(locked);
    }
    validateProviders([this.toProvider(id, user.id, check.pkg)]);
    await this.repo.update({ id, userId: user.id }, { package: check.pkg, updatedAt: new Date() });
  }

  /** 删除：插件包、安装记录、记录和每日缓存在一个事务里删；不看白名单。不是自己的或不存在返回 false */
  async remove(id: string, userId: string): Promise<boolean> {
    const row = await this.repo.findOneBy({ id, userId });
    if (!row) return false;
    const uninstalled = await this.dataSource.transaction(async manager => {
      await manager.query('DELETE FROM user_plugins WHERE id = $1 AND user_id = $2', [id, userId]);
      const [, affected] = await manager.query('DELETE FROM plugin_installations WHERE user_id = $1 AND plugin_id = $2', [userId, id]);
      await this.records.clear(userId, id, manager);
      await delistBySource(manager, userId, id);
      return affected > 0;
    });
    if (uninstalled) void this.analytics.record(userId, 'plugin_uninstalled', { plugin: id });
    return true;
  }
}
