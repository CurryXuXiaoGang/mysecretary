import { describe, it, expect } from 'vitest';
import * as os from 'node:os';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { S3Client } from '@aws-sdk/client-s3';
import {
  AiNewsCandidates,
  AiNewsFileReader,
  S3AiNewsFileReader,
  LocalAiNewsFileReader,
} from './ai-news.source';
import { makeFetchFile } from './testing/fetch-sample';

// 假读取器：按日期返回预设内容，记录调用次数
class FakeReader extends AiNewsFileReader {
  private calls: string[] = [];
  constructor(private readonly responses: Record<string, unknown | null>) {
    super();
  }
  async read(date: string): Promise<unknown | null> {
    this.calls.push(date);
    return this.responses[date] ?? null;
  }
  get readCalls(): string[] { return this.calls; }
  clearCalls(): void { this.calls = []; }
}

// 假 S3 客户端：按 key 返回指定内容或抛错
class FakeS3Client {
  private readonly responses: Record<string, { body?: string; error?: Error }> = {};

  returns(key: string, body: object): this {
    this.responses[key] = { body: JSON.stringify(body) };
    return this;
  }

  throws(key: string, err: Error): this {
    this.responses[key] = { error: err };
    return this;
  }

  async send(cmd: unknown): Promise<{ Body: { transformToString(): Promise<string> } }> {
    const key = (cmd as { input: { Key: string } }).input.Key;
    const r = this.responses[key];
    if (!r) {
      throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' });
    }
    if (r.error) throw r.error;
    return { Body: { transformToString: async () => r.body! } };
  }

  asClient(): Pick<S3Client, 'send'> {
    return this as unknown as Pick<S3Client, 'send'>;
  }
}

// 固定的基准时间：北京时间 2026-12-20 10:00:00
const NOW = new Date('2026-12-20T02:00:00.000Z'); // UTC 02:00 = 北京 10:00
const TODAY = '2026-12-20';
const YESTERDAY = '2026-12-19';

describe('AiNewsCandidates candidates()', () => {
  it('按评分降序最多返回 MAX(30) 条', async () => {
    // 生成 40 条不同链接、评分各异的文章
    const entries = Array.from({ length: 40 }, (_, i) => ({
      link: `https://example.com/news/${i}`,
      score: 100 - i,
      published: `2026-12-20T05:00:00+08:00`,
    }));
    const fake = new FakeReader({ [TODAY]: makeFetchFile(TODAY, entries), [YESTERDAY]: null });
    const candidates = new AiNewsCandidates(fake, 70);

    const result = await candidates.candidates(NOW);

    expect(result).toHaveLength(AiNewsCandidates.MAX);
    // 分数降序
    for (let i = 0; i < result.length - 1; i++) {
      expect(result[i].score).toBeGreaterThanOrEqual(result[i + 1].score);
    }
    // id 从 1 连续编号
    expect(result[0].id).toBe(1);
    expect(result[result.length - 1].id).toBe(AiNewsCandidates.MAX);
  });

  it('跨两份文件合并，按 link 去重（先出现的优先）', async () => {
    const sharedLink = 'https://example.com/shared';
    const todayEntries = [
      { link: sharedLink, score: 95, title: '今天版本', published: `2026-12-20T05:00:00+08:00` },
    ];
    const yesterdayEntries = [
      { link: sharedLink, score: 90, title: '昨天版本', published: `2026-12-19T22:00:00+08:00` },
      { link: 'https://example.com/only-yesterday', score: 85, published: `2026-12-19T23:00:00+08:00` },
    ];
    const fake = new FakeReader({
      [TODAY]: makeFetchFile(TODAY, todayEntries),
      [YESTERDAY]: makeFetchFile(YESTERDAY, yesterdayEntries),
    });
    const candidates = new AiNewsCandidates(fake, 70);

    const result = await candidates.candidates(NOW);

    expect(result).toHaveLength(2);
    // 共同链接保留今天那份（先出现），标题是今天的
    const shared = result.find((c) => c.link === sharedLink)!;
    expect(shared.title).toBe('今天版本');
    expect(result.some((c) => c.link === 'https://example.com/only-yesterday')).toBe(true);
  });

  it('发布时间超过 24 小时前的被丢弃', async () => {
    const entries = [
      { score: 90, published: `2026-12-19T09:59:00+08:00`, link: 'https://example.com/old' },
      { score: 85, published: `2026-12-19T10:01:00+08:00`, link: 'https://example.com/recent' },
    ];
    // NOW 是北京 2026-12-20T10:00，24 小时前是 2026-12-19T10:00
    // old: 2026-12-19T09:59+08:00 → 超过 24 小时 → 丢弃
    // recent: 2026-12-19T10:01+08:00 → 在 24 小时内 → 保留
    const fake = new FakeReader({ [TODAY]: makeFetchFile(TODAY, entries), [YESTERDAY]: null });
    const candidates = new AiNewsCandidates(fake, 70);

    const result = await candidates.candidates(NOW);

    expect(result).toHaveLength(1);
    expect(result[0].link).toBe('https://example.com/recent');
  });

  it('评分低于 minScore 的被丢弃', async () => {
    const entries = [
      { score: 70, link: 'https://example.com/pass', published: `2026-12-20T05:00:00+08:00` },
      { score: 69, link: 'https://example.com/fail', published: `2026-12-20T05:00:00+08:00` },
    ];
    const fake = new FakeReader({ [TODAY]: makeFetchFile(TODAY, entries), [YESTERDAY]: null });
    const candidates = new AiNewsCandidates(fake, 70);

    const result = await candidates.candidates(NOW);

    expect(result).toHaveLength(1);
    expect(result[0].link).toBe('https://example.com/pass');
  });

  it('今天文件缺失时用昨天的文件', async () => {
    const fake = new FakeReader({
      [TODAY]: null,
      [YESTERDAY]: makeFetchFile(YESTERDAY, [{ score: 80, published: `2026-12-19T12:00:00+08:00` }]),
    });
    const candidates = new AiNewsCandidates(fake, 70);

    const result = await candidates.candidates(NOW);

    expect(result).toHaveLength(1);
  });

  it('两份文件都缺失时返回空列表', async () => {
    const fake = new FakeReader({ [TODAY]: null, [YESTERDAY]: null });
    const candidates = new AiNewsCandidates(fake, 70);

    const result = await candidates.candidates(NOW);

    expect(result).toHaveLength(0);
  });

  it('缺少必填字段（title/link/score/published/source/summary）的条目被丢弃', async () => {
    // 直接构造有问题的 raw 数据
    const raw = {
      meta: { date: TODAY },
      entries: [
        { title: '', link: 'https://example.com/empty-title', published: `2026-12-20T05:00:00+08:00`, source: 'x', summary: 'x', score: 80 },
        { title: '有效', published: `2026-12-20T05:00:00+08:00`, source: 'x', summary: 'x', score: 80 }, // 缺 link
        { title: '有效', link: 'https://example.com/valid', source: 'x', summary: 'x', score: 80 },      // 缺 published
        { title: '有效', link: 'https://example.com/valid2', published: `2026-12-20T05:00:00+08:00`, source: 'x', summary: 'x', score: 80 }, // 合法
      ],
    };
    const fake = new FakeReader({ [TODAY]: raw, [YESTERDAY]: null });
    const candidates = new AiNewsCandidates(fake, 70);

    const result = await candidates.candidates(NOW);

    // 只有最后一条完整合法
    expect(result).toHaveLength(1);
    expect(result[0].link).toBe('https://example.com/valid2');
  });

  it('非 https 链接的条目被丢弃', async () => {
    const raw = {
      meta: { date: TODAY },
      entries: [
        { title: 'HTTP', link: 'http://example.com/insecure', published: `2026-12-20T05:00:00+08:00`, source: 'x', summary: 'x', score: 80 },
        { title: 'HTTPS', link: 'https://example.com/secure', published: `2026-12-20T05:00:00+08:00`, source: 'x', summary: 'x', score: 80 },
      ],
    };
    const fake = new FakeReader({ [TODAY]: raw, [YESTERDAY]: null });
    const candidates = new AiNewsCandidates(fake, 70);

    const result = await candidates.candidates(NOW);

    expect(result).toHaveLength(1);
    expect(result[0].link).toBe('https://example.com/secure');
  });

  it('同一日期范围的结果被缓存 10 分钟，第二次调用不再读文件', async () => {
    const fake = new FakeReader({
      [TODAY]: makeFetchFile(TODAY, [{ score: 90, published: `2026-12-20T05:00:00+08:00` }]),
      [YESTERDAY]: null,
    });
    const candidates = new AiNewsCandidates(fake, 70);

    await candidates.candidates(NOW);
    fake.clearCalls();

    // 5 分钟后，缓存有效
    const now2 = new Date(NOW.getTime() + 5 * 60_000);
    await candidates.candidates(now2);
    expect(fake.readCalls).toHaveLength(0);

    // 11 分钟后，缓存过期
    const now3 = new Date(NOW.getTime() + 11 * 60_000);
    await candidates.candidates(now3);
    expect(fake.readCalls).toHaveLength(2); // 重新读了两份文件
  });
});

describe('S3AiNewsFileReader read()', () => {
  const bucket = 'my-ai-bucket';
  const prefix = 'news-data/';
  const date = '2026-12-20';
  const key = `${prefix}fetch-${date}.json`;

  it('正常情况返回解析后的 JSON 对象', async () => {
    const data = makeFetchFile(date, [{ score: 90 }]);
    const client = new FakeS3Client().returns(key, data);
    const reader = new S3AiNewsFileReader(client.asClient(), bucket, prefix);

    const result = await reader.read(date);

    expect(result).not.toBeNull();
    expect((result as { meta: { date: string } }).meta.date).toBe(date);
  });

  it('S3 抛出 NoSuchKey 返回 null', async () => {
    const client = new FakeS3Client(); // 未注册 key → 默认 NoSuchKey
    const reader = new S3AiNewsFileReader(client.asClient(), bucket, prefix);

    expect(await reader.read(date)).toBeNull();
  });

  it('S3 抛出 AccessDenied 返回 null', async () => {
    const err = Object.assign(new Error('AccessDenied'), { name: 'AccessDenied' });
    const client = new FakeS3Client().throws(key, err);
    const reader = new S3AiNewsFileReader(client.asClient(), bucket, prefix);

    expect(await reader.read(date)).toBeNull();
  });

  it('$metadata.httpStatusCode 为 403 返回 null', async () => {
    const err = Object.assign(new Error('Forbidden'), {
      name: 'SomeError',
      $metadata: { httpStatusCode: 403 },
    });
    const client = new FakeS3Client().throws(key, err);
    const reader = new S3AiNewsFileReader(client.asClient(), bucket, prefix);

    expect(await reader.read(date)).toBeNull();
  });

  it('$metadata.httpStatusCode 为 404 返回 null', async () => {
    const err = Object.assign(new Error('NotFound'), {
      name: 'SomeError',
      $metadata: { httpStatusCode: 404 },
    });
    const client = new FakeS3Client().throws(key, err);
    const reader = new S3AiNewsFileReader(client.asClient(), bucket, prefix);

    expect(await reader.read(date)).toBeNull();
  });

  it('其他 S3 错误也返回 null（不抛出）', async () => {
    const err = Object.assign(new Error('NetworkError'), { name: 'NetworkError' });
    const client = new FakeS3Client().throws(key, err);
    const reader = new S3AiNewsFileReader(client.asClient(), bucket, prefix);

    await expect(reader.read(date)).resolves.toBeNull();
  });
});

describe('LocalAiNewsFileReader read()', () => {
  it('文件存在时返回解析后的对象', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-news-test-'));
    const date = '2026-12-20';
    const data = makeFetchFile(date, [{ score: 90 }]);
    await fs.writeFile(path.join(tmpDir, `fetch-${date}.json`), JSON.stringify(data), 'utf-8');
    const reader = new LocalAiNewsFileReader(tmpDir);

    const result = await reader.read(date);

    await fs.rm(tmpDir, { recursive: true });
    expect(result).not.toBeNull();
    expect((result as { meta: { date: string } }).meta.date).toBe(date);
  });

  it('文件不存在时返回 null', async () => {
    const reader = new LocalAiNewsFileReader('/nonexistent/path');
    expect(await reader.read('2026-12-20')).toBeNull();
  });
});
