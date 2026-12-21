import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { readAiNewsConfig, isAiNewsConfigured } from './ai-news/ai-news.config';
import { createAiNewsFileReader } from './ai-news/ai-news.source';
import { AiNewsGenerator } from './ai-news/ai-news.generator';
import { AiNewsProvider } from './ai-news/ai-news.provider';
import { PluginRegistry } from './plugin-registry';
import type { PluginUserContext } from './plugin.types';
import { createChatModel } from '../chat/chat-model.factory';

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

describe('createChatModel 工厂', () => {
  it('createChatModel 是函数', () => {
    expect(typeof createChatModel).toBe('function');
  });
});
