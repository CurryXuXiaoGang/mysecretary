// backend/src/plugins/recipes/user-plugins.service.ts
import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { DataSource, Repository } from 'typeorm';
import { AIMessage } from '@langchain/core/messages';
// Nest 按构造函数参数的类型注入，这几个类必须值导入，不能写成 import type
import { CreditService } from '../../billing/credit.service';
import { PluginInstallationsService } from '../plugin-installations.service';
import type { User } from '../../users/entities/user.entity';
import type { Language } from '../../i18n/language';
import { t } from '../../i18n/messages';
import { dateToCN } from '../../common/date.util';
import { validateProviders } from '../plugin-registry';
import { toDetail, type RecipePreviewDto } from '../plugins.dto';
import type { PluginUserContext } from '../plugin.types';
import { UserPlugin } from './entities/user-plugin.entity';
import {
  checkRecipePackage, newRecipeId, RECIPE_LIMITS,
  type RecipeCheck, type RecipeIssue, type RecipePackage,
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
    async dailyContent(day, hash) {
      const entry = daily.get(day);
      return entry && entry.hash === hash ? entry.body : null;
    },
    async saveDailyContent(day, hash, body) { daily.set(day, { hash, body }); },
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
    return this.toProvider(row.id, row.userId, check.pkg, row.createdAt);
  }

  private toProvider(id: string, ownerId: string, pkg: RecipePackage, createdAt: Date): RecipeProvider {
    return new RecipeProvider(id, ownerId, pkg, createdAt, {
      records: this.records,
      credits: this.credits,
      model: this.model,
    });
  }

  // --- Task 6.1：白名单 ---

  /** 配置 user_plugins.allowed_user_ids：编号数组，或 ["*"] 表示所有人；没配时谁都不能建。只管新建、编辑、预览 */
  canCreate(userId: string): boolean {
    const ids = (this.config.get<Array<string | number>>('user_plugins.allowed_user_ids') ?? []).map(String);
    return ids.includes('*') || ids.includes(String(userId));
  }

  // --- Task 6.2：预览和新建 ---

  /** 按草稿生成预览：和保存后同一个执行器，只是依赖换成替身 */
  async preview(user: User, raw: unknown, language: Language): Promise<RecipePreviewDto> {
    if (!this.canCreate(user.id)) throw new RecipeForbiddenError();
    const check = checkRecipePackage(raw, language, language);
    if (!check.ok) throw new RecipeInvalidError(check.issues);
    const pkg = check.pkg;
    const ctx: PluginUserContext = {
      userId: user.id,
      timezone: user.timezone || 'Asia/Shanghai',
      language,
      now: new Date(),
    };
    const provider = new RecipeProvider(PREVIEW_ID, user.id, pkg, ctx.now, previewDeps(pkg, dateToCN(ctx.now, ctx.timezone), language));
    return {
      detail: toDetail(provider.manifest, true, language, { serviceName: null, connection: null, mine: true }),
      page: await provider.getPage(ctx, 'home'),
      dailyCard: provider.dailyCard ? await provider.dailyCard(ctx) : null,
      examples: pkg.abilities.map(a => a.example ?? a.when),
    };
  }

  /** 新建：检查、登记检查、20 个上限、生成编号、写库、装上 */
  async create(user: User, raw: unknown, language: Language): Promise<{ id: string }> {
    if (!this.canCreate(user.id)) throw new RecipeForbiddenError();
    const check = checkRecipePackage(raw, language, language);
    if (!check.ok) throw new RecipeInvalidError(check.issues);
    if (await this.repo.count({ where: { userId: user.id } }) >= RECIPE_LIMITS.plugins) {
      throw new RecipeInvalidError([{ path: 'plugins', reason: t('recipe.limit', { max: RECIPE_LIMITS.plugins }, language) }]);
    }
    const id = await this.unusedId();
    // 和官方插件同一套登记检查，自建插件编号的 u- 前缀不会被拦（只有 PluginRegistry 的构造函数拦）
    validateProviders([this.toProvider(id, user.id, check.pkg, new Date())]);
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

  // Task 6.3 加 getPackage、update、remove
}
