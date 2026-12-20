import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AIMessage } from '@langchain/core/messages';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';
import { User } from '../../users/entities/user.entity';
import { AiNewsDigest } from './entities/ai-news-digest.entity';
import { AiNewsDigestStore } from './ai-news.digest';
import { AiNewsGenerator } from './ai-news.generator';
import type { PluginUserContext } from '../plugin.types';
import type { AiNewsCandidate } from './ai-news.source';
import type { CreditService } from '../../billing/credit.service';
import { dateToCN } from '../../common/date.util';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, AiNewsDigest]);

describe.skipIf(!ds)('AiNewsGenerator', () => {
  let store: AiNewsDigestStore;

  // 北京时间 2026-12-20 10:00
  let userId: string;
  const now = new Date('2026-12-20T02:00:00.000Z'); // UTC，北京时间恰好是 10:00
  let ctx: PluginUserContext;
  const digestDate = dateToCN(now, 'Asia/Shanghai'); // '2026-12-20'

  const cand1: AiNewsCandidate = {
    id: 1,
    title: 'AI 大模型新突破',
    summary: '技术里程碑，推理能力提升显著',
    source: '科技日报',
    link: 'https://tech.example.com/ai-1',
    published: new Date(now.getTime() - 60 * 60 * 1000).toISOString(),
    score: 90,
  };

  const makeCandidates = (items: AiNewsCandidate[]) =>
    ({ candidates: async () => items }) as any;

  const makeCredits = (
    opts: { hasBalance?: boolean; consumeError?: Error } = {},
  ): Pick<CreditService, 'hasBalance' | 'consume'> => ({
    hasBalance: async () => opts.hasBalance ?? true,
    consume: async () => {
      if (opts.consumeError) throw opts.consumeError;
    },
  });

  // 假模型：返回带 usage_metadata 的 AIMessage
  const makeModel = (content: unknown, outputTokens?: number) => ({
    invoke: vi.fn().mockResolvedValue(
      new AIMessage({
        content: typeof content === 'string' ? content : JSON.stringify(content),
        ...(outputTokens !== undefined
          ? { usage_metadata: { input_tokens: 50, output_tokens: outputTokens, total_tokens: 50 + outputTokens } }
          : {}),
      }),
    ),
  });

  beforeEach(async () => {
    await ds!.query('TRUNCATE plugin_ai_news_digests, users RESTART IDENTITY CASCADE');
    const rows = await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('gen@test.com', 'x') RETURNING id`);
    userId = String(rows[0].id);
    ctx = { userId, timezone: 'Asia/Shanghai', language: 'zh', now };
    store = new AiNewsDigestStore(ds!);
  });

  afterAll(() => destroyTestDataSource(ds));

  // --- peek ---
  describe('peek', () => {
    it('无任何记录 → missing', async () => {
      const gen = new AiNewsGenerator(makeModel([]), null, store, makeCredits(), 5);
      expect((await gen.peek(ctx)).status).toBe('missing');
    });

    it('今天有 ready 的一行 → 返回 ready 且 items 一致', async () => {
      const items = [{ title: 'T', why: 'W', source: 'S', link: 'https://x.com/1' }];
      await store.claim(userId, digestDate);
      await store.markReady(userId, digestDate, items, 100);
      const gen = new AiNewsGenerator(makeModel([]), null, store, makeCredits(), 5);
      const r = await gen.peek(ctx);
      expect(r.status).toBe('ready');
      if (r.status === 'ready') expect(r.items).toEqual(items);
    });

    it('今天有 generating 的一行 → generating', async () => {
      await store.claim(userId, digestDate);
      const gen = new AiNewsGenerator(makeModel([]), null, store, makeCredits(), 5);
      expect((await gen.peek(ctx)).status).toBe('generating');
    });

    it('昨天的 ready 行 → missing（换日）', async () => {
      const yesterday = dateToCN(new Date(now.getTime() - 24 * 60 * 60 * 1000), 'Asia/Shanghai');
      const items = [{ title: 'T', why: 'W', source: 'S', link: 'https://x.com/1' }];
      await store.claim(userId, yesterday);
      await store.markReady(userId, yesterday, items, 100);
      const gen = new AiNewsGenerator(makeModel([]), null, store, makeCredits(), 5);
      expect((await gen.peek(ctx)).status).toBe('missing');
    });
  });

  // --- ensure ---
  describe('ensure', () => {
    // ① 没有候选来源（candidates=null）→ unconfigured，不调用模型，不查余额，不写库
    it('① candidates=null → unconfigured，模型和数据库都不被调用', async () => {
      const model = makeModel([]);
      const gen = new AiNewsGenerator(model, null, store, makeCredits(), 5);
      const r = await gen.ensure(ctx);
      expect(r.status).toBe('unconfigured');
      expect(model.invoke).not.toHaveBeenCalled();
      expect(await store.get(userId)).toBeNull();
    });

    // ①.5 候选列表为空 → empty，不调用模型，不查余额，不扣点，不写库
    it('candidates.candidates() 返回 [] → empty，不调模型、不查余额、不扣点、不写库', async () => {
      const model = makeModel([]);
      const hasBalanceSpy = vi.fn().mockResolvedValue(true);
      const consumeSpy = vi.fn();
      const gen = new AiNewsGenerator(
        model,
        makeCandidates([]),
        store,
        { hasBalance: hasBalanceSpy, consume: consumeSpy },
        5,
      );
      const r = await gen.ensure(ctx);
      expect(r.status).toBe('empty');
      expect(model.invoke).not.toHaveBeenCalled();
      expect(hasBalanceSpy).not.toHaveBeenCalled();
      expect(consumeSpy).not.toHaveBeenCalled();
      expect(await store.get(userId)).toBeNull();
    });

    // ② 余额为零 → insufficient，不调用模型
    it('② 余额为零 → insufficient，模型不被调用', async () => {
      const model = makeModel([]);
      const gen = new AiNewsGenerator(model, makeCandidates([cand1]), store, makeCredits({ hasBalance: false }), 5);
      const r = await gen.ensure(ctx);
      expect(r.status).toBe('insufficient');
      expect(model.invoke).not.toHaveBeenCalled();
    });

    // ③ 生成时模型不带工具：invoke 只收到一个参数（消息数组），没有第二个 options 参数
    it('③ 调用模型时只传消息数组，不传 tools 等选项', async () => {
      const model = makeModel([{ title: 'T', why: 'W', source: 'S', link: cand1.link }], 300);
      const gen = new AiNewsGenerator(model, makeCandidates([cand1]), store, makeCredits(), 5);
      await gen.ensure(ctx);
      expect(model.invoke).toHaveBeenCalledOnce();
      // 只传了一个参数（消息数组），没有第二个 options
      expect(model.invoke.mock.calls[0]).toHaveLength(1);
    });

    // ④ 模型返回的链接全不在候选里 → failed，DB 写 failed
    it('④ 链接不在候选里的条目全部丢弃，一条不剩 → failed，DB 也写 failed', async () => {
      const model = makeModel([
        { title: 'T', why: 'W', source: 'S', link: 'https://FABRICATED.example.com/not-in-candidates' },
      ]);
      const gen = new AiNewsGenerator(model, makeCandidates([cand1]), store, makeCredits(), 5);
      const r = await gen.ensure(ctx);
      expect(r.status).toBe('failed');
      expect((await store.get(userId))?.status).toBe('failed');
    });

    // ⑤ 生成成功：写 ready，扣点，consume 以 outputTokens=450 直接调用
    it('⑤ 生成成功 → ready，DB 写 ready，consume(userId, 450) 被调用（outputTokens=450）', async () => {
      const consumeSpy = vi.fn();
      const model = makeModel(
        [{ title: 'AI大模型新突破', why: '值得关注', source: '科技日报', link: cand1.link }],
        450,
      );
      const gen = new AiNewsGenerator(
        model,
        makeCandidates([cand1]),
        store,
        { hasBalance: async () => true, consume: consumeSpy },
        5,
      );
      const r = await gen.ensure(ctx);
      expect(r.status).toBe('ready');
      if (r.status === 'ready') {
        expect(r.items).toHaveLength(1);
        expect(r.items[0].link).toBe(cand1.link);
      }
      expect(consumeSpy).toHaveBeenCalledWith(userId, 450);
      expect((await store.get(userId))?.status).toBe('ready');
    });

    // ⑥ consume 抛错 → 只记日志，新闻照常返回 ready
    it('⑥ consume 抛错 → 返回 ready，不抛出给调用方', async () => {
      const model = makeModel([{ title: 'T', why: 'W', source: 'S', link: cand1.link }], 100);
      const gen = new AiNewsGenerator(
        model,
        makeCandidates([cand1]),
        store,
        makeCredits({ consumeError: new Error('INSUFFICIENT_CREDITS') }),
        5,
      );
      const r = await gen.ensure(ctx);
      expect(r.status).toBe('ready');
    });

    // ⑦ 今天已生成过：直接返回已有内容，不调用模型，不扣点
    it('⑦ 今天已 ready → 返回已有内容，模型和 consume 都不被调用', async () => {
      const items = [{ title: 'AI大模型新突破', why: '值得关注', source: '科技日报', link: cand1.link }];
      await store.claim(userId, digestDate);
      await store.markReady(userId, digestDate, items, 100);
      const consumeSpy = vi.fn();
      const model = makeModel([]);
      const gen = new AiNewsGenerator(
        model,
        makeCandidates([cand1]),
        store,
        { hasBalance: async () => true, consume: consumeSpy },
        5,
      );
      const r = await gen.ensure(ctx);
      expect(r.status).toBe('ready');
      expect(model.invoke).not.toHaveBeenCalled();
      expect(consumeSpy).not.toHaveBeenCalled();
    });

    // 边界：outputTokens = 4500 → consume 收到 4500
    it('outputTokens=4500 时 consume 以 4500 调用', async () => {
      const consumeSpy = vi.fn();
      const model = makeModel(
        [{ title: 'T', why: 'W', source: 'S', link: cand1.link }],
        4500,
      );
      const gen = new AiNewsGenerator(
        model,
        makeCandidates([cand1]),
        store,
        { hasBalance: async () => true, consume: consumeSpy },
        5,
      );
      await gen.ensure(ctx);
      expect(consumeSpy).toHaveBeenCalledWith(userId, 4500);
    });

    // 边界：outputTokens = 4501 → consume 收到 4501
    it('outputTokens=4501 时 consume 以 4501 调用', async () => {
      const consumeSpy = vi.fn();
      const model = makeModel(
        [{ title: 'T', why: 'W', source: 'S', link: cand1.link }],
        4501,
      );
      const gen = new AiNewsGenerator(
        model,
        makeCandidates([cand1]),
        store,
        { hasBalance: async () => true, consume: consumeSpy },
        5,
      );
      await gen.ensure(ctx);
      expect(consumeSpy).toHaveBeenCalledWith(userId, 4501);
    });

    // usage_metadata 缺失时：按字数估算 rawTokens，直接传给 consume
    it('usage_metadata 缺失时 consume 以估算 rawTokens 调用', async () => {
      const payload = [{ title: 'T', why: 'W', source: 'S', link: cand1.link }];
      // 不传 outputTokens → makeModel 不设 usage_metadata
      const model = makeModel(payload);
      const consumeSpy = vi.fn();
      const gen = new AiNewsGenerator(
        model,
        makeCandidates([cand1]),
        store,
        { hasBalance: async () => true, consume: consumeSpy },
        5,
      );
      await gen.ensure(ctx);
      expect(consumeSpy).toHaveBeenCalledOnce();
      const calledWith: number = consumeSpy.mock.calls[0][1];
      const expectedText = JSON.stringify(payload);
      const rawTokens = Math.ceil(expectedText.length / 2);
      expect(calledWith).toBe(rawTokens);
    });
  });

  describe('按请求语言生成', () => {
    const makeGenerator = (model: ReturnType<typeof makeModel>) =>
      new AiNewsGenerator(model, makeCandidates([cand1]), store, makeCredits(), 5);

    it('英文请求：交给模型的提示词要求英文输出，候选行用英文标签', async () => {
      const model = makeModel([{ title: 'Model X ships', why: 'It matters', link: cand1.link }], 300);
      const gen = makeGenerator(model);
      await gen.ensure({ ...ctx, language: 'en' });
      const [messages] = model.invoke.mock.calls[0];
      const system = String(messages[0].content);
      const human = String(messages[1].content);
      expect(system).toContain('Write in English');
      expect(system).toContain('at most 80 characters');
      expect(human).toContain("Today's date:");
      expect(human).toContain('Title:');
    });

    it('中文请求：提示词要求用中文写', async () => {
      const model = makeModel([{ title: 'T', why: 'W', link: cand1.link }], 300);
      const gen = makeGenerator(model);
      await gen.ensure({ ...ctx, language: 'zh' });
      const system = String(model.invoke.mock.calls[0][0][0].content);
      expect(system).toContain('用中文写');
      expect(system).toContain('不超过30字');
    });

    it('英文：标题截到 80 个字符、说明截到 160 个字符', async () => {
      const model = makeModel([{ title: 'a'.repeat(100), why: 'b'.repeat(200), link: cand1.link }], 300);
      const gen = makeGenerator(model);
      const out = await gen.ensure({ ...ctx, language: 'en' });
      expect(out.status).toBe('ready');
      if (out.status !== 'ready') return;
      expect(out.items[0].title).toHaveLength(80);
      expect(out.items[0].why).toHaveLength(160);
    });

    it('来源名字取候选原样，不用模型给的', async () => {
      const model = makeModel([{ title: 'T', why: 'W', source: 'Translated Source', link: cand1.link }], 300);
      const gen = makeGenerator(model);
      const out = await gen.ensure({ ...ctx, language: 'en' });
      if (out.status !== 'ready') throw new Error('应为 ready');
      expect(out.items[0].source).toBe(cand1.source);
    });

    // 这条直接通过：它锁定"当天的那一份不因换语言重新生成"（规格 plugin/ai-news「每人每天一份」）
    it('当天已有中文的一份：英文请求返回它，不调用模型、不扣点', async () => {
      const zhModel = makeModel([{ title: '中文标题', why: '中文说明', link: cand1.link }], 300);
      await makeGenerator(zhModel).ensure({ ...ctx, language: 'zh' });
      const enModel = makeModel([{ title: 'EN', why: 'EN', link: cand1.link }], 300);
      const out = await makeGenerator(enModel).ensure({ ...ctx, language: 'en' });
      expect(out.status).toBe('ready');
      if (out.status !== 'ready') return;
      expect(out.items[0].title).toBe('中文标题');
      expect(enModel.invoke).not.toHaveBeenCalled();
    });
  });
});
