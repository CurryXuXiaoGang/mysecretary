// backend/src/plugins/recipes/recipe.provider.spec.ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AIMessage } from '@langchain/core/messages';
import { validateChatCard, validatePage } from '../plugin-output';
import {
  RecipeProvider, dailySettingsHash, poolIndexFor,
  type RecipeDeps,
} from './recipe.provider';
import type { RecipePackage, RecipeField } from './recipe-package';
import type { RecipeRecordBook, RecipeRecord } from './recipe-records.service';
import { RecipeRecordError } from './recipe-records.service';
import type { PluginUserContext } from '../plugin.types';
import type { Language } from '../../i18n/language';

// ─── 内存记录本 ────────────────────────────────────────────────────────────────

class InMemoryRecordBook implements RecipeRecordBook {
  records: RecipeRecord[] = [];
  dailyMap = new Map<string, { body: string; hash: string }>();
  private nextId = 1;

  async add(_day: string, values: Record<string, unknown>, fields: RecipeField[], language: Language): Promise<RecipeRecord> {
    if (this.records.length >= 5000) throw new RecipeRecordError(language === 'zh' ? '记录本满了' : 'full');
    const hasVal = fields.some(f => values[f.key] !== undefined && values[f.key] !== null);
    if (!hasVal) throw new RecipeRecordError(language === 'zh' ? '至少填一个' : 'empty');
    const record: RecipeRecord = { id: String(this.nextId++), day: _day, data: { ...values }, createdAt: new Date() };
    this.records.unshift(record);
    return record;
  }

  async recent(fromDay: string, limit: number): Promise<RecipeRecord[]> {
    return this.records.filter(r => r.day >= fromDay).slice(0, limit);
  }

  async count(): Promise<number> { return this.records.length; }

  async get(id: string): Promise<RecipeRecord | null> {
    return this.records.find(r => r.id === id) ?? null;
  }

  async remove(id: string): Promise<boolean> {
    const idx = this.records.findIndex(r => r.id === id);
    if (idx === -1) return false;
    this.records.splice(idx, 1);
    return true;
  }

  async dailyContent(day: string, hash: string): Promise<string | null> {
    const e = this.dailyMap.get(day);
    if (!e || e.hash !== hash) return null;
    return e.body;
  }

  async saveDailyContent(day: string, hash: string, body: string): Promise<void> {
    this.dailyMap.set(day, { body, hash });
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeBook(): InMemoryRecordBook { return new InMemoryRecordBook(); }

function makeRecordsDep(book: InMemoryRecordBook) {
  return {
    bookFor: vi.fn().mockReturnValue(book),
    clear: vi.fn().mockResolvedValue(undefined),
  };
}

function makeCredits(opts: { hasBalance?: boolean } = {}) {
  return {
    hasBalance: vi.fn().mockResolvedValue(opts.hasBalance ?? true),
    consume: vi.fn().mockResolvedValue(undefined),
  };
}

function makeModel(content: string, outputTokens?: number) {
  return {
    invoke: vi.fn().mockResolvedValue(
      new AIMessage({
        content,
        ...(outputTokens !== undefined
          ? { usage_metadata: { input_tokens: 5, output_tokens: outputTokens, total_tokens: 5 + outputTokens } }
          : {}),
      }),
    ),
  };
}

function makeCtx(overrides: Partial<PluginUserContext> = {}): PluginUserContext {
  return {
    userId: 'u1',
    timezone: 'Asia/Shanghai',
    language: 'zh',
    now: new Date('2026-12-23T10:00:00Z'), // CN = 2026-12-23 18:00
    ...overrides,
  };
}

// 最小合法插件包（喝水打卡）
const waterPkg: RecipePackage = {
  version: 1,
  language: 'zh',
  name: '喝水打卡',
  icon: { glyph: '水', color: '#2563EB' },
  intro: '记录每天喝水量',
  record: { fields: [{ key: 'f1', label: '杯数', type: 'number', unit: '杯' }] },
  abilities: [
    { action: 'add_record', when: '用户说喝了水时', example: '刚喝了两杯水' },
    { action: 'show_recent', when: '用户问最近喝水时' },
  ],
  page: { show: 'records' },
};

// 收集箱插件（建议任务）
const inboxPkg: RecipePackage = {
  version: 1,
  language: 'zh',
  name: '收集箱',
  icon: { glyph: '收', color: '#059669' },
  intro: '先记下，再变成建议任务',
  record: { fields: [{ key: 'f1', label: '内容', type: 'text' }] },
  abilities: [
    { action: 'suggest_tasks', when: '用户说整理收集箱时', prompt: '整理成可执行的任务', recentDays: 7 },
  ],
};

function makeProvider(pkg: RecipePackage, deps?: Partial<RecipeDeps>, book?: InMemoryRecordBook): [RecipeProvider, InMemoryRecordBook, ReturnType<typeof makeCredits>] {
  const b = book ?? makeBook();
  const credits = makeCredits();
  const model = makeModel('模型回复', 100);
  const provider = new RecipeProvider(
    'u-test0001',
    'u1',
    pkg,
    new Date('2026-12-01T00:00:00Z'),
    { records: makeRecordsDep(b) as any, credits, model, ...deps },
  );
  return [provider, b, credits];
}

// ─── dailySettingsHash / poolIndexFor ────────────────────────────────────────

describe('dailySettingsHash', () => {
  it('返回 64 个十六进制字符', () => {
    const h = dailySettingsHash({ source: 'pool', pool: ['a', 'b'], order: 'sequential' });
    expect(h).toMatch(/^[0-9a-f]{64}$/);
  });

  it('设置相同时哈希相同', () => {
    const d = { source: 'model' as const, prompt: 'xxx' };
    expect(dailySettingsHash(d)).toBe(dailySettingsHash(d));
  });

  it('设置不同时哈希不同', () => {
    expect(dailySettingsHash({ source: 'model' as const, prompt: 'a' })).not.toBe(
      dailySettingsHash({ source: 'model' as const, prompt: 'b' }),
    );
  });
});

describe('poolIndexFor', () => {
  it('同一天同一插件编号同一大小返回相同值', () => {
    const a = poolIndexFor('u-abc12345', '2026-12-23', 10);
    const b = poolIndexFor('u-abc12345', '2026-12-23', 10);
    expect(a).toBe(b);
  });

  it('返回值在 [0, size) 范围内', () => {
    for (let size = 1; size <= 10; size++) {
      const idx = poolIndexFor('u-test0001', '2026-12-23', size);
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(size);
    }
  });

  it('不同日期可能不同（允许碰撞，但两天应有不同）', () => {
    const days = Array.from({ length: 30 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 11, 1) + i * 86400000);
      return d.toISOString().slice(0, 10);
    });
    const indices = new Set(days.map(d => poolIndexFor('u-test0001', d, 100)));
    expect(indices.size).toBeGreaterThan(1); // 30天里至少有不同值
  });
});

// ─── manifest & isAvailableTo ─────────────────────────────────────────────────

describe('RecipeProvider: manifest & isAvailableTo', () => {
  it('manifest.id = id', () => {
    const [p] = makeProvider(waterPkg);
    expect(p.manifest.id).toBe('u-test0001');
  });

  it('isAvailableTo 自己 → true', () => {
    const [p] = makeProvider(waterPkg);
    expect(p.isAvailableTo({ userId: 'u1', language: 'zh' })).toBe(true);
  });

  it('isAvailableTo 其他人 → false', () => {
    const [p] = makeProvider(waterPkg);
    expect(p.isAvailableTo({ userId: 'u2', language: 'zh' })).toBe(false);
  });

  it('capabilities 数量等于 abilities 数量', () => {
    const [p] = makeProvider(waterPkg);
    expect(p.capabilities).toHaveLength(waterPkg.abilities.length);
  });

  it('add_record changesData = true', () => {
    const [p] = makeProvider(waterPkg);
    const cap = p.capabilities.find(c => c.name === 'add_record')!;
    expect(cap.changesData).toBe(true);
  });

  it('show_recent changesData = false', () => {
    const [p] = makeProvider(waterPkg);
    const cap = p.capabilities.find(c => c.name === 'show_recent')!;
    expect(cap.changesData).toBe(false);
  });
});

// ─── Scenario: 记一条 ─────────────────────────────────────────────────────────

describe('Scenario: 记一条', () => {
  it('调用后记录本多一条，result 有 saved 字段', async () => {
    const [p, book] = makeProvider(waterPkg);
    const cap = p.capabilities.find(c => c.name === 'add_record')!;
    const ctx = makeCtx();
    const { result } = await cap.invoke(ctx, { f1: 2 });

    expect(book.records).toHaveLength(1);
    expect(book.records[0].day).toBe('2026-12-23');
    expect(book.records[0].data['f1']).toBe(2);
    expect((result as any).saved).toBeDefined();
    expect((result as any).saved.values['杯数']).toBe(2);
  });

  it('返回的卡片包含记录内容且通过 validateChatCard', async () => {
    const [p] = makeProvider(waterPkg);
    const cap = p.capabilities.find(c => c.name === 'add_record')!;
    const { card } = await cap.invoke(makeCtx(), { f1: 3 });

    expect(card).toBeDefined();
    const validated = validateChatCard(card);
    const textBlock = validated.blocks.find(b => b.type === 'text') as any;
    expect(textBlock.text).toContain('杯数');
    expect(textBlock.text).toContain('3');
  });

  it('RecipeRecordError → result.error（无卡片）', async () => {
    const [p] = makeProvider(waterPkg);
    const cap = p.capabilities.find(c => c.name === 'add_record')!;
    // 不传任何字段值 → book.add 抛 RecipeRecordError
    const { result, card } = await cap.invoke(makeCtx(), {});
    expect((result as any).error).toBeDefined();
    expect(card).toBeUndefined();
  });

  it('补记 3 天前：记在那一天', async () => {
    const [p, book] = makeProvider(waterPkg);
    const cap = p.capabilities.find(c => c.name === 'add_record')!;
    const { result } = await cap.invoke(makeCtx(), { f1: 1, date: '2026-12-20' });
    expect((result as any).saved.day).toBe('2026-12-20');
    expect(book.records[0].day).toBe('2026-12-20');
  });

  it('日期是明天、31 天前或格式不对：不写入，返回日期错误', async () => {
    for (const date of ['2026-12-24', '2026-11-22', '12-20']) {
      const [p, book] = makeProvider(waterPkg);
      const cap = p.capabilities.find(c => c.name === 'add_record')!;
      const { result, card } = await cap.invoke(makeCtx(), { f1: 1, date });
      expect((result as any).error, date).toBe('日期只能是今天或之前 30 天内');
      expect(card).toBeUndefined();
      expect(book.records).toHaveLength(0);
    }
  });

  it('工具参数说明跟插件包语言走：英文插件的 date 说明里没有汉字', () => {
    const enPkg: RecipePackage = {
      ...waterPkg, language: 'en', name: 'Water', icon: { glyph: 'W', color: '#2563EB' }, intro: 'Water log',
      record: { fields: [{ key: 'f1', label: 'Cups', type: 'number', unit: 'cups' }] },
      abilities: [{ action: 'add_record', when: 'When the user drinks water' }],
    };
    const [p] = makeProvider(enPkg);
    const schema = p.capabilities[0].schema as z.ZodObject<Record<string, z.ZodTypeAny>>;
    expect(schema.shape.date.description).not.toMatch(/[一-鿿]/);
  });
});

// ─── Scenario: 看最近 ─────────────────────────────────────────────────────────

describe('Scenario: 看最近', () => {
  it('返回 days 数组含每天杯数合计', async () => {
    const [p, book] = makeProvider(waterPkg);
    const cap = p.capabilities.find(c => c.name === 'show_recent')!;

    await book.add('2026-12-23', { f1: 2 }, waterPkg.record!.fields, 'zh');
    await book.add('2026-12-23', { f1: 3 }, waterPkg.record!.fields, 'zh');
    await book.add('2026-12-22', { f1: 1 }, waterPkg.record!.fields, 'zh');

    const { result } = await cap.invoke(makeCtx(), { days: 7 });
    const days = (result as any).days as Array<{ day: string; count: number; sums: Record<string, number> }>;

    const dec23 = days.find(d => d.day === '2026-12-23')!;
    expect(dec23.count).toBe(2);
    expect(dec23.sums['杯数']).toBe(5);

    const dec22 = days.find(d => d.day === '2026-12-22')!;
    expect(dec22.count).toBe(1);
    expect(dec22.sums['杯数']).toBe(1);
  });

  it('卡片通过 validateChatCard', async () => {
    const [p, book] = makeProvider(waterPkg);
    const cap = p.capabilities.find(c => c.name === 'show_recent')!;
    await book.add('2026-12-23', { f1: 2 }, waterPkg.record!.fields, 'zh');
    const { card } = await cap.invoke(makeCtx(), {});
    expect(() => validateChatCard(card)).not.toThrow();
  });

  it('这几天没有记录时卡片含 recipe.recent.none 文字', async () => {
    const [p] = makeProvider(waterPkg);
    const cap = p.capabilities.find(c => c.name === 'show_recent')!;
    const { card } = await cap.invoke(makeCtx(), {});
    const validated = validateChatCard(card);
    const textBlock = validated.blocks.find(b => b.type === 'text') as any;
    expect(textBlock.text).toContain('这几天没有记录');
  });
});

// ─── Scenario: 建议任务不写任务 ───────────────────────────────────────────────

describe('Scenario: 建议任务不写任务', () => {
  it('返回 3 条建议且 changesData = false', async () => {
    const suggestions = [
      { title: '买菜', date: '2026-12-24' },
      { title: '整理书架' },
      { title: '回邮件' },
    ];
    const model = makeModel(JSON.stringify(suggestions), 150);
    const [p] = makeProvider(inboxPkg, { model } as any);
    const cap = p.capabilities.find(c => c.name === 'suggest_tasks')!;

    expect(cap.changesData).toBe(false);

    const { result } = await cap.invoke(makeCtx(), { material: '收集箱内容' });
    expect((result as any).suggestions).toHaveLength(3);
  });

  it('suggest_tasks 卡片通过 validateChatCard', async () => {
    const suggestions = [{ title: '完成报告', date: '2026-12-24', durationMin: 60 }];
    const model = makeModel(JSON.stringify(suggestions), 100);
    const [p] = makeProvider(inboxPkg, { model } as any);
    const cap = p.capabilities.find(c => c.name === 'suggest_tasks')!;
    const { card } = await cap.invoke(makeCtx(), { material: '测试' });
    expect(() => validateChatCard(card)).not.toThrow();
  });

  it('没有合格建议时返回空数组和 none 提示', async () => {
    const model = makeModel('这里没有 JSON 数组', 20);
    const [p] = makeProvider(inboxPkg, { model } as any);
    const cap = p.capabilities.find(c => c.name === 'suggest_tasks')!;
    const { result, card } = await cap.invoke(makeCtx(), { material: '测试' });
    expect((result as any).suggestions).toHaveLength(0);
    expect(card).toBeUndefined(); // 没有建议时无卡片
  });
});

// ─── Scenario: 余额不够 ───────────────────────────────────────────────────────

describe('Scenario: 余额不够', () => {
  it('ask_model：hasBalance=false → 不调用模型，返回 noCredits 错误', async () => {
    const model = makeModel('x', 10);
    const credits = makeCredits({ hasBalance: false });
    const askPkg: RecipePackage = {
      version: 1, language: 'zh', name: '问答', icon: { glyph: '答', color: '#7C3AED' },
      intro: '回答问题',
      abilities: [{ action: 'ask_model', when: '用户问时', prompt: '回答' }],
    };
    const [p] = makeProvider(askPkg, { model, credits } as any);
    const cap = p.capabilities.find(c => c.name === 'ask_model')!;
    const { result } = await cap.invoke(makeCtx(), { material: '问题' });

    expect(model.invoke).not.toHaveBeenCalled();
    expect((result as any).error).toContain('点数不够');
  });

  it('suggest_tasks：hasBalance=false → 不调用模型', async () => {
    const model = makeModel('[]', 10);
    const credits = makeCredits({ hasBalance: false });
    const [p] = makeProvider(inboxPkg, { model, credits } as any);
    const cap = p.capabilities.find(c => c.name === 'suggest_tasks')!;
    const { result } = await cap.invoke(makeCtx(), { material: '内容' });

    expect(model.invoke).not.toHaveBeenCalled();
    expect((result as any).error).toBeDefined();
    expect((result as any).error).toContain('点数不够');
  });
});

// ─── Scenario: 失败不扣点 ─────────────────────────────────────────────────────

describe('Scenario: 失败不扣点', () => {
  it('ask_model：模型抛错 → consume 不被调用，返回 modelFailed 错误', async () => {
    const model = { invoke: vi.fn().mockRejectedValue(new Error('timeout')) };
    const credits = makeCredits();
    const askPkg: RecipePackage = {
      version: 1, language: 'zh', name: '问答', icon: { glyph: '答', color: '#7C3AED' },
      intro: '回答问题',
      abilities: [{ action: 'ask_model', when: '用户问时', prompt: '回答' }],
    };
    const [p] = makeProvider(askPkg, { model, credits } as any);
    const cap = p.capabilities.find(c => c.name === 'ask_model')!;
    const { result } = await cap.invoke(makeCtx(), { material: '问题' });

    expect(credits.consume).not.toHaveBeenCalled();
    expect((result as any).error).toContain('没写出来');
  });

  it('ask_model：成功后 consume(userId, outputTokens) 被调用', async () => {
    const model = makeModel('回复内容', 200);
    const credits = makeCredits();
    const askPkg: RecipePackage = {
      version: 1, language: 'zh', name: '问答', icon: { glyph: '答', color: '#7C3AED' },
      intro: '回答问题',
      abilities: [{ action: 'ask_model', when: '用户问时', prompt: '回答' }],
    };
    const [p] = makeProvider(askPkg, { model, credits } as any);
    const cap = p.capabilities.find(c => c.name === 'ask_model')!;
    await cap.invoke(makeCtx(), { material: '问题' });

    expect(credits.consume).toHaveBeenCalledWith('u1', 200);
  });

  it('suggest_tasks：模型抛错 → consume 不被调用，返回 modelFailed 错误', async () => {
    const model = { invoke: vi.fn().mockRejectedValue(new Error('timeout')) };
    const credits = makeCredits();
    const [p] = makeProvider(inboxPkg, { model, credits } as any);
    const cap = p.capabilities.find(c => c.name === 'suggest_tasks')!;
    const { result } = await cap.invoke(makeCtx(), { material: '内容' });

    expect(credits.consume).not.toHaveBeenCalled();
    expect((result as any).error).toContain('没写出来');
  });
});

// ─── Scenario: 扣点失败不吞掉 ────────────────────────────────────────────────

describe('Scenario: 扣点失败不吞掉', () => {
  it('ask_model：consume 抛错 → invoke 拒绝，不返回 modelFailed', async () => {
    const model = makeModel('回复内容', 50);
    const credits = {
      hasBalance: vi.fn().mockResolvedValue(true),
      consume: vi.fn().mockRejectedValue(new Error('db down')),
    };
    const askPkg: RecipePackage = {
      version: 1, language: 'zh', name: '问答', icon: { glyph: '答', color: '#7C3AED' },
      intro: '回答问题',
      abilities: [{ action: 'ask_model', when: '用户问时', prompt: '回答' }],
    };
    const [p] = makeProvider(askPkg, { model, credits } as any);
    const cap = p.capabilities.find(c => c.name === 'ask_model')!;

    await expect(cap.invoke(makeCtx(), { material: '问题' })).rejects.toThrow('db down');
  });

  it('suggest_tasks：consume 抛错 → invoke 拒绝，不返回 modelFailed', async () => {
    const model = makeModel(JSON.stringify([{ title: '整理桌面' }]), 80);
    const credits = {
      hasBalance: vi.fn().mockResolvedValue(true),
      consume: vi.fn().mockRejectedValue(new Error('db down')),
    };
    const [p] = makeProvider(inboxPkg, { model, credits } as any);
    const cap = p.capabilities.find(c => c.name === 'suggest_tasks')!;

    await expect(cap.invoke(makeCtx(), { material: '内容' })).rejects.toThrow('db down');
  });
});
