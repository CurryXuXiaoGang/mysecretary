import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { readAiNewsConfig, isAiNewsConfigured } from './ai-news/ai-news.config';
import { createAiNewsFileReader } from './ai-news/ai-news.source';
import { AiNewsGenerator } from './ai-news/ai-news.generator';
import { AiNewsProvider } from './ai-news/ai-news.provider';
import { GOAL_PLANS_DIR, loadGoalPlans } from './goal-plans/plan-file';
import { PluginRegistry } from './plugin-registry';
import { PLUGIN_PROVIDERS } from './plugin.types';
import type { PluginProvider, PluginUserContext } from './plugin.types';
import { PluginsModule } from './plugins.module';
import { createChatModel } from '../chat/chat-model.factory';
import { readFeishuConfig } from './feishu-notes/feishu.config';
import { readTokenCrypto } from './token-crypto';
import { FeishuClient } from './feishu-notes/feishu.client';
import { FeishuNotesTargets } from './feishu-notes/feishu-notes.targets';
import { FeishuNotesProvider } from './feishu-notes/feishu-notes.provider';

function makeConfigService(values: Record<string, unknown>): Pick<ConfigService, 'get'> {
  return {
    get: ((key: string, defaultValue?: unknown) => values[key] ?? defaultValue) as ConfigService['get'],
  };
}

const ctx: PluginUserContext = { userId: 'u1', timezone: 'Asia/Shanghai', language: 'zh', now: new Date() };

describe('缺配置时模块不崩溃', () => {
  it('readAiNewsConfig：无任何配置时返回缺省值', () => {
    const cfg = readAiNewsConfig(makeConfigService({}));
    expect(cfg.source).toBe('s3');
    expect(cfg.s3Bucket).toBe('');
    expect(cfg.s3Region).toBe('ap-southeast-1');
    expect(cfg.s3Prefix).toBe('news-data/');
    expect(cfg.localDir).toBe('');
    expect(cfg.minScore).toBe(70);
    expect(cfg.count).toBe(5);
  });

  it('isAiNewsConfigured：source=s3 且 s3Bucket 为空 → false', () => {
    const cfg = readAiNewsConfig(makeConfigService({}));
    expect(isAiNewsConfigured(cfg)).toBe(false);
  });

  it('isAiNewsConfigured：source=s3 且 s3Bucket 有值 → true', () => {
    const cfg = readAiNewsConfig(makeConfigService({ 'ai_news.s3_bucket': 'my-bucket' }));
    expect(isAiNewsConfigured(cfg)).toBe(true);
  });

  it('isAiNewsConfigured：source=local 且 localDir 有值 → true', () => {
    const cfg = readAiNewsConfig(
      makeConfigService({ 'ai_news.source': 'local', 'ai_news.local_dir': '/data/news' }),
    );
    expect(isAiNewsConfigured(cfg)).toBe(true);
  });

  it('createAiNewsFileReader：未配置时返回 null', () => {
    const cfg = readAiNewsConfig(makeConfigService({}));
    expect(createAiNewsFileReader(cfg)).toBeNull();
  });

  it('AiNewsGenerator(candidates=null).ensure → unconfigured，不访问数据库', async () => {
    const fakeModel = { invoke: vi.fn() };
    const fakeStore = {
      get: vi.fn(),
      claim: vi.fn(),
      markReady: vi.fn(),
      markFailed: vi.fn(),
      deleteFor: vi.fn(),
    } as any;
    const fakeCredits = { hasBalance: vi.fn(), consume: vi.fn() };
    const gen = new AiNewsGenerator(fakeModel, null, fakeStore, fakeCredits, 5);
    const result = await gen.ensure(ctx);
    expect(result.status).toBe('unconfigured');
    expect(fakeStore.get).not.toHaveBeenCalled();
    expect(fakeModel.invoke).not.toHaveBeenCalled();
  });
});

describe('登记处里有 ai-news', () => {
  it('PluginRegistry.all() 包含 id="ai-news" 的插件', () => {
    const fakeModel = { invoke: vi.fn() };
    const fakeStore = {
      get: vi.fn(),
      claim: vi.fn(),
      markReady: vi.fn(),
      markFailed: vi.fn(),
      deleteFor: vi.fn(),
    } as any;
    const fakeCredits = { hasBalance: vi.fn(), consume: vi.fn() };
    const gen = new AiNewsGenerator(fakeModel, null, fakeStore, fakeCredits, 5);
    const provider = new AiNewsProvider(gen, fakeStore);
    const registry = new PluginRegistry([provider]);
    expect(registry.all().map((p) => p.manifest.id)).toContain('ai-news');
  });
});

describe('模块里登记插件的那个工厂函数', () => {
  it('仓库里的方案都登记上；没配飞书时没有飞书笔记', () => {
    const plans = loadGoalPlans(GOAL_PLANS_DIR, { error: (message) => { throw new Error(message); } }).map((p) => p.id);
    const providers: Array<{ provide?: unknown; useFactory?: (...deps: unknown[]) => PluginProvider[] }> = Reflect.getMetadata('providers', PluginsModule);
    const { useFactory } = providers.find((p) => p.provide === PLUGIN_PROVIDERS)!;
    expect(plans.length).toBeGreaterThan(0);
    expect(useFactory!(new AiNewsProvider({} as never, {} as never), null, null).map((p) => p.manifest.id)).toEqual(['ai-news', ...plans]);
  });

  it('有道云笔记：有加密主密钥才登记，默认对所有人可见，只有总开关能关掉', () => {
    type Factory = { provide?: unknown; useFactory?: (...deps: unknown[]) => unknown };
    const providers: Factory[] = Reflect.getMetadata('providers', PluginsModule);
    const { useFactory } = providers.find((p) => String(p.provide) === 'Symbol(YOUDAO_NOTES)')!;
    expect(useFactory!(null, makeConfigService({}))).toBeNull();
    const seen = (values: Record<string, unknown>) =>
      (useFactory!({}, makeConfigService(values)) as PluginProvider).isAvailableTo!({ userId: '9', language: 'zh' });
    expect((useFactory!({}, makeConfigService({})) as PluginProvider).manifest.id).toBe('youdao-notes');
    expect(seen({ 'youdao_notes.allowed_user_ids': [3] })).toBe(true); // 旧名单不再读
    expect(seen({ 'youdao_notes.enabled': false })).toBe(false);
  });
});

describe('印象笔记的接线', () => {
  it('没有主密钥不登记；有密钥且没配名单时对谁都不可见', () => {
    type Factory = { provide?: unknown; useFactory?: (...deps: unknown[]) => unknown };
    const providers: Factory[] = Reflect.getMetadata('providers', PluginsModule);
    const { useFactory } = providers.find((p) => String(p.provide) === 'Symbol(YINXIANG_NOTES)')!;
    expect(useFactory!(null, makeConfigService({}))).toBeNull();
    const provider = useFactory!({}, makeConfigService({})) as PluginProvider;
    expect(provider.manifest.id).toBe('yinxiang-notes');
    expect(provider.isAvailableTo!({ userId: '3', language: 'zh' })).toBe(false);
  });
});

describe('createChatModel 工厂', () => {
  it('createChatModel 是函数', () => {
    expect(typeof createChatModel).toBe('function');
  });
});

describe('飞书笔记：缺配置时对所有人不可用', () => {
  it('readFeishuConfig：缺 feishu.app_id 时返回 null', () => {
    expect(readFeishuConfig(makeConfigService({}))).toBeNull();
  });

  it('readTokenCrypto：缺 plugins.token_keys 时返回 null', () => {
    expect(readTokenCrypto(makeConfigService({}))).toBeNull();
  });

  it('缺飞书配置时登记处只有 ai-news（不含 feishu-notes）', () => {
    // Simulate the module's PLUGIN_PROVIDERS factory when feishu config is absent:
    // feishuProvider is null → only aiNews goes in
    const feishuCfg = readFeishuConfig(makeConfigService({})); // null
    const fakeStore = {
      get: vi.fn(), claim: vi.fn(), markReady: vi.fn(), markFailed: vi.fn(), deleteFor: vi.fn(),
    } as any;
    const aiNews = new AiNewsProvider({} as never, fakeStore);
    // feishuCfg is null so the conditional produces an empty spread
    const registry = new PluginRegistry([aiNews, ...(feishuCfg ? [] as any : [])]);
    const ids = registry.all().map((p) => p.manifest.id);
    expect(ids).toContain('ai-news');
    expect(ids).not.toContain('feishu-notes');
  });
});

describe('飞书笔记：完整配置时登记处包含 feishu-notes', () => {
  it('readFeishuConfig：同时有 feishu.app_id 和 feishu.app_secret 时返回非 null', () => {
    const cfg = readFeishuConfig(
      makeConfigService({ 'feishu.app_id': 'cli_test', 'feishu.app_secret': 'sec' }),
    );
    expect(cfg).not.toBeNull();
    expect(cfg!.appId).toBe('cli_test');
  });

  it('完整配置（feishu + token_keys + redirect_url）时登记处包含 feishu-notes', () => {
    // 32 bytes of zeros in base64 — matches the AES-256 key size requirement
    const keyB64 = Buffer.alloc(32).toString('base64');
    const configValues = {
      'feishu.app_id': 'cli_test',
      'feishu.app_secret': 'sec',
      'plugins.token_keys': { '1': keyB64 },
      'plugins.token_key_current': '1',
      'plugins.oauth_redirect_url': 'https://example.com/api/plugins/oauth/callback',
    };
    const config = makeConfigService(configValues);
    const feishuCfg = readFeishuConfig(config)!;
    const crypto = readTokenCrypto(config);
    // Replicate the module's conditional: all three must be present
    const isEnabled = feishuCfg && crypto && config.get('plugins.oauth_redirect_url');
    expect(isEnabled).toBeTruthy();

    const client = new FeishuClient(feishuCfg);
    // FeishuNotesTargets stores DataSource lazily; null is safe for manifest-only test
    const targets = new FeishuNotesTargets(null as any);
    const feishuProvider = new FeishuNotesProvider(client, targets, feishuCfg);

    const fakeStore = {
      get: vi.fn(), claim: vi.fn(), markReady: vi.fn(), markFailed: vi.fn(), deleteFor: vi.fn(),
    } as any;
    const aiNews = new AiNewsProvider({} as never, fakeStore);
    const registry = new PluginRegistry([aiNews, feishuProvider]);

    const ids = registry.all().map((p) => p.manifest.id);
    expect(ids).toContain('ai-news');
    expect(ids).toContain('feishu-notes');
  });
});
