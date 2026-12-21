import { Module } from '@nestjs/common';
import { PluginInstallationsService } from './plugin-installations.service';
import { PluginRegistry } from './plugin-registry';
import { PluginRuntime } from './plugin-runtime';
import { PLUGIN_PROVIDERS } from './plugin.types';
import { PluginsController } from './plugins.controller';
import { PluginChatBridge } from './plugin-chat.bridge';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { BillingModule } from '../billing/billing.module';
import { ThrottlerModule } from '@nestjs/throttler';
import { createAuthThrottleOptions } from '../auth/auth.throttle';
import { CreditService } from '../billing/credit.service';
import { PluginConnectionService } from './plugin-connection.service';
import { PluginOAuthController } from './plugin-oauth.controller';
import { PLUGIN_TOKEN_CRYPTO, readTokenCrypto } from './token-crypto';
import { PluginInstallation } from './entities/plugin-installation.entity';
import { AiNewsDigest } from './ai-news/entities/ai-news-digest.entity';
import { PluginConnection } from './entities/plugin-connection.entity';
import { PluginOAuthState } from './entities/plugin-oauth-state.entity';
import { FeishuNotesTarget } from './feishu-notes/entities/feishu-notes-target.entity';
import { readAiNewsConfig } from './ai-news/ai-news.config';
import { AiNewsCandidates, createAiNewsFileReader } from './ai-news/ai-news.source';
import { AiNewsDigestStore } from './ai-news/ai-news.digest';
import { AiNewsGenerator, AI_NEWS_CHAT_MODEL } from './ai-news/ai-news.generator';
import { AiNewsProvider } from './ai-news/ai-news.provider';
import { createChatModel } from '../chat/chat-model.factory';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { PluginProvider } from './plugin.types';

// 模块内部的候选来源令牌；外部不使用
const AI_NEWS_CANDIDATES = Symbol('AI_NEWS_CANDIDATES');

@Module({
  imports: [
    TypeOrmModule.forFeature([PluginInstallation, AiNewsDigest, PluginConnection, PluginOAuthState, FeishuNotesTarget]),
    BillingModule,
    ThrottlerModule.forRootAsync({ inject: [ConfigService], useFactory: createAuthThrottleOptions }),
  ],
  controllers: [PluginsController, PluginOAuthController],
  providers: [
    PluginRegistry,
    PluginInstallationsService,
    PluginRuntime,
    PluginChatBridge,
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
    // --- 登记处 ---
    {
      provide: PLUGIN_PROVIDERS,
      useFactory: (provider: AiNewsProvider): PluginProvider[] => [provider],
      inject: [AiNewsProvider],
    },
    // --- 账号连接 ---
    PluginConnectionService,
    {
      provide: PLUGIN_TOKEN_CRYPTO,
      useFactory: (config: ConfigService) => readTokenCrypto(config),
      inject: [ConfigService],
    },
  ],
  exports: [PluginRuntime, PluginRegistry, PluginInstallationsService, PluginChatBridge, PluginConnectionService],
})
export class PluginsModule {}
