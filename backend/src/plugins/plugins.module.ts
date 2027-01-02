import { Module, Logger } from '@nestjs/common';
import { PluginInstallationsService } from './plugin-installations.service';
import { GoalPlanProvider } from './goal-plans/goal-plan.provider';
import { loadGoalPlans, GOAL_PLANS_DIR } from './goal-plans/plan-file';
import { PluginRegistry } from './plugin-registry';
import { PluginRuntime } from './plugin-runtime';
import { PLUGIN_PROVIDERS } from './plugin.types';
import { PluginsController } from './plugins.controller';
import { PluginChatBridge } from './plugin-chat.bridge';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { BillingModule } from '../billing/billing.module';
import { TestAccountOwnersModule } from '../test-account/test-account-owners.module';
import { CreditService } from '../billing/credit.service';
import { PluginInstallation } from './entities/plugin-installation.entity';
import { AiNewsDigest } from './ai-news/entities/ai-news-digest.entity';
import { readAiNewsConfig } from './ai-news/ai-news.config';
import { AiNewsCandidates, createAiNewsFileReader } from './ai-news/ai-news.source';
import { AiNewsDigestStore } from './ai-news/ai-news.digest';
import { AiNewsGenerator, AI_NEWS_CHAT_MODEL } from './ai-news/ai-news.generator';
import { AiNewsProvider } from './ai-news/ai-news.provider';
import { createChatModel } from '../chat/chat-model.factory';
import { PluginConnection } from './entities/plugin-connection.entity';
import { PluginOAuthState } from './entities/plugin-oauth-state.entity';
import { PluginConnectionService } from './plugin-connection.service';
import { PluginOAuthController } from './plugin-oauth.controller';
import { PluginKeyController } from './plugin-key.controller';
import { PLUGIN_TOKEN_CRYPTO, readTokenCrypto } from './token-crypto';
import { FeishuNotesTarget } from './feishu-notes/entities/feishu-notes-target.entity';
import { readFeishuConfig } from './feishu-notes/feishu.config';
import { FeishuClient } from './feishu-notes/feishu.client';
import { FeishuNotesTargets } from './feishu-notes/feishu-notes.targets';
import { FeishuNotesProvider } from './feishu-notes/feishu-notes.provider';
import { SdkMcpClient } from './mcp/mcp-client';
import { readNoteAllowedIds, readNoteEveryoneOrNobody } from './personal-notes/notes.config';
import type { NotesProvider } from './personal-notes/notes.provider';
import { YoudaoBackend } from './youdao-notes/youdao.backend';
import { ConnectionFolderStore } from './personal-notes/note-folders';
import { youdaoNotesProvider } from './youdao-notes/youdao.plugin';
import { YinxiangBackend } from './yinxiang-notes/yinxiang.backend';
import { yinxiangNotesProvider } from './yinxiang-notes/yinxiang.plugin';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { PluginProvider } from './plugin.types';
import type { TokenCrypto } from './token-crypto';
import type { FeishuConfig } from './feishu-notes/feishu.config';
import { PluginDirectory } from './plugin-directory';
import { PackageKinds } from './market/package-kind';
import { MarketPlugin } from './market/entities/market-plugin.entity';
import { MarketReport } from './market/entities/market-report.entity';
import { MarketService } from './market/market.service';
import { RecipePackageKind } from './market/recipe-kind';
import { ReviewPages } from './market/review-pages';
import { MarketController } from './market/market.controller';
import { MarketReviewController } from './market/review.controller';
import { OwnerTodoController } from './market/owner-todo.controller';
import { UserPlugin } from './recipes/entities/user-plugin.entity';
import { PluginRecord } from './recipes/entities/plugin-record.entity';
import { PluginDailyContent } from './recipes/entities/plugin-daily-content.entity';
import { RecipeRecordsService } from './recipes/recipe-records.service';
import { UserPluginsService } from './recipes/user-plugins.service';
import { UserPluginsController } from './recipes/user-plugins.controller';
import { RECIPE_CHAT_MODEL } from './recipes/recipe-model';

import { RemotePlugin } from './remote/entities/remote-plugin.entity';
import { RemotePluginDisabled } from './remote/entities/remote-plugin-disabled.entity';
import { RemotePluginsService } from './remote/remote-plugins.service';
import { RemotePluginsController } from './remote/remote-plugins.controller';
import { MCP_CLIENT } from './remote/contracts';
import { SafeMcpClient } from './remote/safe-mcp';
import { RemoteKind } from './remote/remote-kind';

// 模块内部的候选来源令牌；外部不使用
const AI_NEWS_CANDIDATES = Symbol('AI_NEWS_CANDIDATES');
// 飞书配置令牌；外部不使用
const FEISHU_CONFIG = Symbol('FEISHU_CONFIG');
// 有道云笔记的提供者令牌；外部不使用
const YOUDAO_NOTES = Symbol('YOUDAO_NOTES');
// 印象笔记的提供者令牌；外部不使用
const YINXIANG_NOTES = Symbol('YINXIANG_NOTES');

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PluginInstallation,
      AiNewsDigest,
      PluginConnection,
      PluginOAuthState,
      FeishuNotesTarget,
      UserPlugin,
      PluginRecord,
      PluginDailyContent,
      MarketPlugin,
      MarketReport,
      RemotePlugin,
      RemotePluginDisabled,
    ]),
    BillingModule,
    TestAccountOwnersModule,
    // 公开的授权回调按 IP 限流
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }]),
  ],
  // 市场的两个控制器要在 PluginsController 之前（/plugins/:id 会把它们吃掉）
  controllers: [MarketController, MarketReviewController, OwnerTodoController, PluginsController, PluginOAuthController, UserPluginsController, PluginKeyController, RemotePluginsController],
  providers: [
    PluginRegistry,
    PluginInstallationsService,
    PluginRuntime,
    PluginChatBridge,
    // --- 用户自建插件 ---
    PluginDirectory,
    PackageKinds,
    MarketService,
    RecipePackageKind,
    ReviewPages,
    RecipeRecordsService,
    UserPluginsService,
    {
      provide: RECIPE_CHAT_MODEL,
      useFactory: (config: ConfigService) => createChatModel(config),
      inject: [ConfigService],
    },
    // --- 外部服务插件 ---
    RemotePluginsService,
    RemoteKind,
    { provide: MCP_CLIENT, useFactory: () => new SafeMcpClient() },
    // --- 插件连接（通用）---
    // NestJS resolves PLUGIN_TOKEN_CRYPTO via @Inject on the last constructor param
    PluginConnectionService,
    {
      provide: PLUGIN_TOKEN_CRYPTO,
      useFactory: (config: ConfigService) => readTokenCrypto(config),
      inject: [ConfigService],
    },
    // --- 每日AI新闻 ---
    {
      provide: AI_NEWS_CHAT_MODEL,
      useFactory: (config: ConfigService) => createChatModel(config),
      inject: [ConfigService],
    },
    {
      provide: AiNewsDigestStore,
      useFactory: (ds: DataSource) => new AiNewsDigestStore(ds),
      inject: [DataSource],
    },
    {
      provide: AI_NEWS_CANDIDATES,
      useFactory: (config: ConfigService): AiNewsCandidates | null => {
        const cfg = readAiNewsConfig(config);
        const reader = createAiNewsFileReader(cfg);
        return reader ? new AiNewsCandidates(reader, cfg.minScore) : null;
      },
      inject: [ConfigService],
    },
    {
      provide: AiNewsGenerator,
      useFactory: (
        model: BaseChatModel,
        candidates: AiNewsCandidates | null,
        store: AiNewsDigestStore,
        credits: CreditService,
        config: ConfigService,
      ) => new AiNewsGenerator(model, candidates, store, credits, readAiNewsConfig(config).count),
      inject: [AI_NEWS_CHAT_MODEL, AI_NEWS_CANDIDATES, AiNewsDigestStore, CreditService, ConfigService],
    },
    {
      provide: AiNewsProvider,
      useFactory: (gen: AiNewsGenerator, store: AiNewsDigestStore) => new AiNewsProvider(gen, store),
      inject: [AiNewsGenerator, AiNewsDigestStore],
    },
    // --- 飞书笔记（配置不完整时所有提供者为 null，插件不出现在列表）---
    {
      provide: FEISHU_CONFIG,
      useFactory: (config: ConfigService): FeishuConfig | null => readFeishuConfig(config),
      inject: [ConfigService],
    },
    {
      provide: FeishuClient,
      useFactory: (
        cfg: FeishuConfig | null,
        crypto: TokenCrypto | null,
        config: ConfigService,
      ): FeishuClient | null =>
        cfg && crypto && config.get<string>('plugins.oauth_redirect_url')
          ? new FeishuClient(cfg)
          : null,
      inject: [FEISHU_CONFIG, PLUGIN_TOKEN_CRYPTO, ConfigService],
    },
    {
      provide: FeishuNotesTargets,
      useFactory: (client: FeishuClient | null, ds: DataSource): FeishuNotesTargets | null =>
        client ? new FeishuNotesTargets(ds) : null,
      inject: [FeishuClient, DataSource],
    },
    {
      provide: FeishuNotesProvider,
      useFactory: (
        client: FeishuClient | null,
        targets: FeishuNotesTargets | null,
        cfg: FeishuConfig | null,
      ): FeishuNotesProvider | null =>
        client && targets && cfg ? new FeishuNotesProvider(client, targets, cfg) : null,
      inject: [FeishuClient, FeishuNotesTargets, FEISHU_CONFIG],
    },
    // --- 有道云笔记（没配加密主密钥时为 null；默认对所有人开放，youdao_notes.enabled 关掉后对所有人不可见）---
    {
      provide: YOUDAO_NOTES,
      useFactory: (crypto: TokenCrypto | null, config: ConfigService, ds: DataSource): NotesProvider | null =>
        crypto
          ? youdaoNotesProvider(new YoudaoBackend(new SdkMcpClient()), readNoteEveryoneOrNobody(config, 'youdao_notes'), new ConnectionFolderStore(ds))
          : null,
      inject: [PLUGIN_TOKEN_CRYPTO, ConfigService, DataSource],
    },
    // --- 印象笔记（没配加密主密钥时为 null；名单为空对所有人不可见）---
    {
      provide: YINXIANG_NOTES,
      useFactory: (crypto: TokenCrypto | null, config: ConfigService, ds: DataSource): NotesProvider | null =>
        crypto
          ? yinxiangNotesProvider(new YinxiangBackend(), readNoteAllowedIds(config, 'yinxiang_notes'), new ConnectionFolderStore(ds))
          : null,
      inject: [PLUGIN_TOKEN_CRYPTO, ConfigService, DataSource],
    },
    // --- 登记处（拆解方案从仓库的文件里读）---
    {
      provide: PLUGIN_PROVIDERS,
      useFactory: (aiNews: AiNewsProvider, feishu: FeishuNotesProvider | null, youdao: NotesProvider | null, yinxiang: NotesProvider | null): PluginProvider[] => [
        aiNews,
        ...(feishu ? [feishu] : []),
        ...(youdao ? [youdao] : []),
        ...(yinxiang ? [yinxiang] : []),
        ...loadGoalPlans(GOAL_PLANS_DIR, new Logger('GoalPlans')).map(p => new GoalPlanProvider(p)),
      ],
      inject: [AiNewsProvider, FeishuNotesProvider, YOUDAO_NOTES, YINXIANG_NOTES],
    },
  ],
  exports: [PluginRuntime, PluginRegistry, PluginDirectory, PluginInstallationsService, PluginChatBridge, UserPluginsService, PackageKinds, MarketService],
})
export class PluginsModule {}
