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
import { readTokenCrypto } from './token-crypto';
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

describe('飞书笔记的登记条件', () => {
  type Factory = { provide?: unknown; useFactory?: (...deps: unknown[]) => unknown };
  const factory = () => (Reflect.getMetadata('providers', PluginsModule) as Factory[]).find((p) => p.provide === FeishuNotesProvider)!.useFactory!;

  it('没有主密钥不登记', () => {
    expect(readTokenCrypto(makeConfigService({}))).toBeNull();
    expect(factory()(null, makeConfigService({}), null)).toBeNull();
  });

  it('有主密钥就登记，不要求全局飞书应用；没配名单时对谁都不可见', () => {
    const provider = factory()({}, makeConfigService({}), null) as PluginProvider;
    const registry = new PluginRegistry([provider]);
    expect(registry.all().map((p) => p.manifest.id)).toEqual(['feishu-notes']);
    expect(provider.isAvailableTo!({ userId: '3', language: 'zh' })).toBe(false);
  });

  it('名单写 "*" 对所有人开放', () => {
    const provider = factory()({}, makeConfigService({ 'feishu_notes.allowed_user_ids': ['*'] }), null) as PluginProvider;
    expect(provider.isAvailableTo!({ userId: '3', language: 'zh' })).toBe(true);
  });
});
