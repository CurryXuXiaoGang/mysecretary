// backend/src/plugins/recipes/user-plugins.service.ts
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { DataSource, Repository } from 'typeorm';
import { AIMessage } from '@langchain/core/messages';
// Nest 按构造函数参数的类型注入，这几个类必须值导入，不能写成 import type
import { CreditService } from '../../billing/credit.service';
import { PluginInstallationsService } from '../plugin-installations.service';
import { TestAccountOwners } from '../../test-account/test-account-owners';
import type { User } from '../../users/entities/user.entity';
import type { Language } from '../../i18n/language';
import { t } from '../../i18n/messages';
import { dateToCN } from '../../common/date.util';
import { validateProviders } from '../plugin-registry';
import { toDetail, type RecipePreviewDto } from '../plugins.dto';
import type { PluginUserContext } from '../plugin.types';
import { UserPlugin } from './entities/user-plugin.entity';
import { PluginNotFoundError } from '../plugin-errors';
import {
  assignFieldKeys, checkRecipePackage, newRecipeId, RECIPE_LIMITS, withoutGeneratedWhen,
  type RecipeCheck, type RecipeField, type RecipeIssue, type RecipePackage,
} from './recipe-package';
import { RecipeProvider, type RecipeDeps } from './recipe.provider';
import { RecipeRecordsService, type RecipeRecord, type RecipeRecordBook } from './recipe-records.service';
import { RECIPE_CHAT_MODEL, type RecipeModel } from './recipe-model';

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

/** 插件包里写的语言；读不出来时为 null */
function languageOf(raw: unknown): Language | null {
  const lang = (raw as { language?: unknown } | null)?.language;
  return lang === 'zh' || lang === 'en' ? lang : null;
}

const PREVIEW_ID = 'u-preview0';

/**
 * 预览用的依赖：记录本在内存里，先放两条示例记录（今天、昨天），写入只进内存；
 * 余额永远够、扣点什么都不做；模型直接回占位文字——不碰注入的模型，不扣点，不写库
 */
function previewDeps(pkg: RecipePackage, today: string, language: Language): RecipeDeps {
  const fields = pkg.record?.fields ?? [];
  const sample = (): Record<string, unknown> => Object.fromEntries(fields.map(f => [
    f.key,
    f.type === 'number' ? 1
      : f.type === 'boolean' ? true
        : f.type === 'choice' ? (f.options ?? [])[0]
          : t('recipe.preview.sampleText', {}, language),
  ]));
  const [y, m, d] = today.split('-').map(Number);
  const yesterday = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
  const records: RecipeRecord[] = fields.length === 0 ? [] : [
    { id: '2', day: today, data: sample(), createdAt: new Date() },
    { id: '1', day: yesterday, data: sample(), createdAt: new Date() },
  ];
  const daily = new Map<string, { hash: string; body: string }>();
  const book: RecipeRecordBook = {
    async add(day, values) {
      const record = { id: String(records.length + 1), day, data: values, createdAt: new Date() };
      records.unshift(record);
      return record;
    },
    async recent(fromDay, limit) { return records.filter(r => r.day >= fromDay).slice(0, limit); },
    async count() { return records.length; },
    async get(id) { return records.find(r => r.id === id) ?? null; },
    async remove(id) {
      const i = records.findIndex(r => r.id === id);
      if (i < 0) return false;
      records.splice(i, 1);
      return true;
    },
    async removeMany(ids) {
      const removed = [...new Set(ids)].flatMap(id => records.filter(r => r.id === id));
      for (const r of removed) records.splice(records.indexOf(r), 1);
      return removed;
    },
    async dailyContent(day, hash) {
      const entry = daily.get(day);
      return entry && entry.hash === hash ? entry.body : null;
    },
    async saveDailyContent(day, hash, body) { daily.set(day, { hash, body }); },
    async dailyTexts() { return []; },
    // 从来没出过：预览里就是第一条
    async lastPoolContent() { return null; },
    async savePoolContent() {},
  };
  const placeholder = t('recipe.preview.modelPlaceholder', {}, language);
  return {
    records: { bookFor: () => book, clear: async () => {} } as unknown as RecipeRecordsService,
    credits: { hasBalance: async () => true, consume: async () => {} },
    model: {
      invoke: async () => new AIMessage({
        content: placeholder,
        usage_metadata: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
      }),
    } as unknown as RecipeModel,
  };
}

/** 编辑时先按旧字段认 key：带着旧 key 的保留，新字段分配旧字段没用过的 key；字段列表形状不对时原样交给检查去报错 */
function withAssignedKeys(raw: unknown, oldFields: RecipeField[]): unknown {
  if (typeof raw !== 'object' || raw === null) return raw;
  const record = (raw as { record?: unknown }).record as { fields?: unknown } | undefined;
  const fields = record?.fields;
  if (!Array.isArray(fields) || !fields.every(f => typeof f === 'object' && f !== null)) return raw;
  return { ...raw, record: { ...record, fields: assignFieldKeys(fields as Array<{ key?: string }>, oldFields) } };
}

/** 记录本里已经有记录时：旧字段不能删、不能改类型；选项字段的旧选项都要还在（只能加） */
function lockedFieldIssues(oldFields: RecipeField[], newFields: RecipeField[], language: Language): RecipeIssue[] {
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

  // 检查存着的插件包：语言按包里写的（读不出来按中文），原因用中文——只进日志
  private check(row: UserPlugin): RecipeCheck {
    return checkRecipePackage(row.package, languageOf(row.package) ?? 'zh', 'zh');
  }

  private build(row: UserPlugin): RecipeProvider | null {
    const check = this.check(row);
    if (!check.ok) {
      const reasons = check.issues.map(i => `${i.path}: ${i.reason}`).join('; ');
      this.logger.error(`自建插件 ${row.id} 读不出来：${reasons}`);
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

  /** 按草稿生成预览：和保存后同一个执行器，只是依赖换成替身 */
  async preview(user: User, raw: unknown, language: Language): Promise<RecipePreviewDto> {
    if (!this.canCreate(user)) throw new RecipeForbiddenError();
    const check = checkRecipePackage(raw, language, language);
    if (!check.ok) throw new RecipeInvalidError(check.issues);
    const pkg = check.pkg;
    const ctx: PluginUserContext = {
      userId: user.id,
      timezone: user.timezone || 'Asia/Shanghai',
      language,
      now: new Date(),
    };
    const provider = new RecipeProvider(PREVIEW_ID, user.id, pkg, previewDeps(pkg, dateToCN(ctx.now, ctx.timezone), language));
    return {
      detail: toDetail(provider.manifest, true, language, { serviceName: null, connection: null, mine: true }),
      page: await provider.getPage(ctx, 'home'),
      dailyCard: provider.dailyCard ? await provider.dailyCard(ctx) : null,
      examples: pkg.abilities.map(a => a.example ?? a.when),
    };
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
    const oldFields = old.ok ? old.pkg.record?.fields ?? [] : [];
    const check = checkRecipePackage(withAssignedKeys(raw, oldFields), packageLanguage, language);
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
    await this.dataSource.transaction(async manager => {
      await manager.query('DELETE FROM user_plugins WHERE id = $1 AND user_id = $2', [id, userId]);
      await manager.query('DELETE FROM plugin_installations WHERE user_id = $1 AND plugin_id = $2', [userId, id]);
      await this.records.clear(userId, id, manager);
    });
    return true;
  }
}
