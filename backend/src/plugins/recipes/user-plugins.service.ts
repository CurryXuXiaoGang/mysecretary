// backend/src/plugins/recipes/user-plugins.service.ts
import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { DataSource, Repository } from 'typeorm';
// Nest 按构造函数参数的类型注入，这几个类必须值导入，不能写成 import type
import { CreditService } from '../../billing/credit.service';
import { PluginInstallationsService } from '../plugin-installations.service';
import type { Language } from '../../i18n/language';
import { UserPlugin } from './entities/user-plugin.entity';
import { checkRecipePackage, type RecipeCheck, type RecipeIssue, type RecipePackage } from './recipe-package';
import { RecipeProvider } from './recipe.provider';
import { RecipeRecordsService } from './recipe-records.service';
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

  // Task 6.2 加 preview、create；Task 6.3 加 getPackage、update、remove
}
