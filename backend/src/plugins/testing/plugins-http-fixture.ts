import { Provider, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { PluginKeyController } from '../plugin-key.controller';
import { AnalyticsService } from '../../analytics/analytics.service';
import { testAnalytics } from '../../analytics/testing/analytics-stub';
import { setupApp } from '../../app.setup';
import { User } from '../../users/entities/user.entity';
import { Task } from '../../tasks/entities/task.entity';
import { CreditService } from '../../billing/credit.service';
import { AiNewsDigest } from '../ai-news/entities/ai-news-digest.entity';
import { PluginInstallation } from '../entities/plugin-installation.entity';
import { PluginConnection } from '../entities/plugin-connection.entity';
import { PluginOAuthState } from '../entities/plugin-oauth-state.entity';
import { PluginAppFlow } from '../entities/plugin-app-flow.entity';
import { FeishuNotesTarget } from '../feishu-notes/entities/feishu-notes-target.entity';
import { UserPlugin } from '../recipes/entities/user-plugin.entity';
import { PluginRecord } from '../recipes/entities/plugin-record.entity';
import { PluginDailyContent } from '../recipes/entities/plugin-daily-content.entity';
import { RecipeRecordsService } from '../recipes/recipe-records.service';
import { UserPluginsService } from '../recipes/user-plugins.service';
import { RECIPE_CHAT_MODEL, type RecipeModel } from '../recipes/recipe-model';
import { newRecipeId } from '../recipes/recipe-package';
import { PluginInstallationsService } from '../plugin-installations.service';
import { PluginRegistry } from '../plugin-registry';
import { PluginDirectory } from '../plugin-directory';
import { PluginRuntime } from '../plugin-runtime';
import { PluginChatBridge } from '../plugin-chat.bridge';
import { PLUGIN_PROVIDERS, type PluginProvider } from '../plugin.types';
import { PluginsController } from '../plugins.controller';
import { UserPluginsController } from '../recipes/user-plugins.controller';
import { PluginConnectionService } from '../plugin-connection.service';
import { PLUGIN_TOKEN_CRYPTO } from '../token-crypto';
import { MarketPlugin } from '../market/entities/market-plugin.entity';
import { MarketReport } from '../market/entities/market-report.entity';
import { PackageKinds } from '../market/package-kind';
import { MarketService } from '../market/market.service';
import { RecipePackageKind } from '../market/recipe-kind';
import { ReviewPages } from '../market/review-pages';
import { MarketController } from '../market/market.controller';
import { MarketReviewController } from '../market/review.controller';
import { ThrottlerGuard } from '@nestjs/throttler';
import { RemotePlugin } from '../remote/entities/remote-plugin.entity';
import { RemotePluginDisabled } from '../remote/entities/remote-plugin-disabled.entity';
import { RemotePluginsService } from '../remote/remote-plugins.service';
import { RemotePluginsController } from '../remote/remote-plugins.controller';
import { MCP_CLIENT } from '../remote/contracts';
import { RemoteKind } from '../remote/remote-kind';
import { testGuardProvider, tokenFor } from '../../testing/session';

export const PLUGINS_ENTITIES = [
  User, Task, PluginInstallation, AiNewsDigest, PluginConnection, PluginOAuthState, FeishuNotesTarget, PluginAppFlow,
  UserPlugin, PluginRecord, PluginDailyContent,
  MarketPlugin, MarketReport, RemotePlugin, RemotePluginDisabled,
];

export interface PluginsAppOptions {
  /** 配置 user_plugins.allowed_user_ids 的值；不给就是没配（谁都不能新建） */
  allowedUserIds?: string[];
  /** 配置 remote_plugins.allowed_user_ids 的值 */
  remoteUserIds?: string[];
  /** 自建插件用的模型；缺省是谁调用谁失败的替身 */
  model?: RecipeModel;
  /** 余额；缺省是余额够、扣点什么都不做 */
  credits?: Pick<CreditService, 'hasBalance' | 'consume'>;
  /** 使用统计的写入口；缺省是功能关闭 */
  analytics?: AnalyticsService;
  /** 配置 plugin_market 的两个名单；不给就是没配 */
  marketUsers?: string[];
  reviewers?: string[];
}

// 用线上同款的 HTTP 配置和真实全局登录守卫起一个仅含插件控制器的应用
// providers：传入的假插件方列表，注入为 PLUGIN_PROVIDERS
// extraProviders：可追加额外依赖，如 { provide: PLUGIN_RUNTIME_TIMEOUT, useValue: 100 }；和前面同名的会覆盖前面的
// options：自建插件用的白名单、模型和余额替身；自建插件走真的 UserPluginsService 和真库
export async function createPluginsApp(
  ds: DataSource,
  providers: PluginProvider[] = [],
  extraProviders: Provider[] = [],
  options: PluginsAppOptions = {},
  extraControllers: Type[] = [],
) {
  const model = options.model
    ?? ({ invoke: async () => { throw new Error('测试里不该调用模型'); } } as unknown as RecipeModel);
  const credits = options.credits ?? { hasBalance: async () => true, consume: async () => {} };
  const moduleRef = await Test.createTestingModule({
    imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }])],
    controllers: [MarketController, MarketReviewController, PluginsController, UserPluginsController, PluginKeyController, RemotePluginsController, ...extraControllers],
    providers: [
      PluginRegistry,
      PluginDirectory,
      PluginInstallationsService,
      PluginRuntime,
      PluginChatBridge,
      RecipeRecordsService,
      UserPluginsService,
      PackageKinds,
      MarketService,
      RecipePackageKind,
      ReviewPages,
      RemotePluginsService,
      RemoteKind,
      { provide: MCP_CLIENT, useValue: {} },
      { provide: PLUGIN_PROVIDERS, useFactory: () => providers },
      {
        provide: ConfigService,
        useValue: {
          get: (key: string, fallback?: unknown) => ({
            'user_plugins.allowed_user_ids': options.allowedUserIds,
            'plugin_market.allowed_user_ids': options.marketUsers,
            'plugin_market.reviewer_user_ids': options.reviewers,
            'remote_plugins.allowed_user_ids': options.remoteUserIds,
          } as Record<string, unknown>)[key] ?? fallback,
        },
      },
      { provide: DataSource, useValue: ds },
      { provide: getRepositoryToken(User), useValue: ds.getRepository(User) },
      { provide: getRepositoryToken(UserPlugin), useValue: ds.getRepository(UserPlugin) },
      { provide: CreditService, useValue: credits },
      { provide: RECIPE_CHAT_MODEL, useValue: model },
      PluginConnectionService,
      { provide: PLUGIN_TOKEN_CRYPTO, useValue: null },
      { provide: AnalyticsService, useValue: options.analytics ?? testAnalytics(ds) },
      testGuardProvider(ds),
      ...extraProviders,
    ],
  }).overrideGuard(ThrottlerGuard).useValue({ canActivate: () => true }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.listen(0);
  return {
    app,
    baseUrl: await app.getUrl(),
    tokenFor,
    moduleRef,
  };
}

// 清空插件相关的表并建两个用户，返回 [userAId, userBId]（RESTART IDENTITY，编号总是 '1' 和 '2'）
export async function resetPluginsDb(ds: DataSource): Promise<[string, string]> {
  await ds.query('TRUNCATE plugin_app_flows, remote_plugin_disabled, remote_plugins, market_reports, market_plugins, plugin_daily_content, plugin_records, user_plugins, plugin_feishu_notes_targets, plugin_oauth_states, plugin_connections, plugin_installations, users RESTART IDENTITY CASCADE');
  const ids: string[] = [];
  for (const email of ['a@example.com', 'b@example.com']) {
    const rows = await ds.query(`INSERT INTO users (nickname) VALUES (NULL) RETURNING id`);
    ids.push(String(rows[0].id));
  }
  return [ids[0], ids[1]];
}

// 直接往 user_plugins 写一行插件包（不过检查，用来造合格的和读不出来的插件）；install 为真时同时装上
export async function insertRecipe(
  ds: DataSource,
  userId: string,
  pkg: unknown,
  opts: { id?: string; install?: boolean } = {},
): Promise<string> {
  const id = opts.id ?? newRecipeId();
  await ds.query('INSERT INTO user_plugins (id, user_id, package) VALUES ($1, $2, $3)', [id, userId, JSON.stringify(pkg)]);
  if (opts.install) {
    await ds.query('INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2)', [userId, id]);
  }
  return id;
}
