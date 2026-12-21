import { Logger } from '@nestjs/common';
import * as fsPromises from 'node:fs/promises';
import * as nodePath from 'node:path';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { dateToCN } from '../../common/date.util';
import type { AiNewsConfig } from './ai-news.config';

const logger = new Logger('AiNewsSource');

export type AiNewsCandidate = {
  id: number;
  title: string;
  summary: string;
  source: string;
  link: string;
  published: string;
  score: number;
};

// 从 ai-daily fetch 文件读原始 JSON；读不到（文件不存在、权限错误等）返回 null
export abstract class AiNewsFileReader {
  abstract read(beijingDate: string): Promise<unknown | null>;
}

export class S3AiNewsFileReader extends AiNewsFileReader {
  constructor(
    private readonly client: Pick<S3Client, 'send'>,
    private readonly bucket: string,
    private readonly prefix: string,
  ) {
    super();
  }

  async read(beijingDate: string): Promise<unknown | null> {
    const key = `${this.prefix}fetch-${beijingDate}.json`;
    try {
      const resp = await (this.client.send as (cmd: unknown) => Promise<{ Body?: { transformToString(): Promise<string> } }>)(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      if (!resp.Body) return null;
      const text = await resp.Body.transformToString();
      return JSON.parse(text) as unknown;
    } catch (err: unknown) {
      const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
      const status = e.$metadata?.httpStatusCode;
      // NoSuchKey / AccessDenied / 403 / 404：正常的"读不到"，不需要报警
      if (e.name === 'NoSuchKey' || e.name === 'AccessDenied' || status === 403 || status === 404) {
        return null;
      }
      logger.warn(`S3 读取失败 key=${key}: ${(err as Error).message}`);
      return null;
    }
  }
}

export class LocalAiNewsFileReader extends AiNewsFileReader {
  constructor(private readonly dir: string) {
    super();
  }

  async read(beijingDate: string): Promise<unknown | null> {
    const filePath = nodePath.join(this.dir, `fetch-${beijingDate}.json`);
    try {
      const text = await fsPromises.readFile(filePath, 'utf-8');
      return JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  }
}

// 根据配置创建对应的读取器；未配置返回 null
export function createAiNewsFileReader(cfg: AiNewsConfig): AiNewsFileReader | null {
  if (cfg.source === 's3') {
    if (!cfg.s3Bucket) return null;
    return new S3AiNewsFileReader(new S3Client({ region: cfg.s3Region }), cfg.s3Bucket, cfg.s3Prefix);
  }
  if (!cfg.localDir) return null;
  return new LocalAiNewsFileReader(cfg.localDir);
}

// 把任意 Date 转成北京日期字符串 YYYY-MM-DD
export function beijingDate(d: Date): string {
  return dateToCN(d, 'Asia/Shanghai');
}

function isHttpsLink(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

type RawEntry = Record<string, unknown>;

function parseEntries(raw: unknown): Array<{ title: string; link: string; source: string; summary: string; published: string; score: number }> {
  if (!raw || typeof raw !== 'object') return [];
  const data = raw as Record<string, unknown>;
  if (!Array.isArray(data.entries)) return [];

  const result: Array<{ title: string; link: string; source: string; summary: string; published: string; score: number }> = [];
  for (const e of data.entries as RawEntry[]) {
    if (
      typeof e.title !== 'string' || !e.title ||
      typeof e.link !== 'string' || !e.link ||
      typeof e.source !== 'string' || !e.source ||
      typeof e.summary !== 'string' || !e.summary ||
      typeof e.published !== 'string' || !e.published ||
      typeof e.score !== 'number'
    ) continue;
    if (!isHttpsLink(e.link)) continue;
    result.push({
      title: e.title,
      link: e.link,
      source: e.source,
      summary: e.summary,
      published: e.published,
      score: e.score,
    });
  }
  return result;
}

export class AiNewsCandidates {
  static readonly CACHE_MS = 600_000;
  static readonly MAX = 30;

  // 键为 "今天日期:昨天日期"，值含过滤结果和缓存时刻
  private readonly cache = new Map<string, { items: AiNewsCandidate[]; fetchedAt: number }>();

  constructor(
    private readonly reader: AiNewsFileReader,
    private readonly minScore: number,
  ) {}

  async candidates(now: Date): Promise<AiNewsCandidate[]> {
    const today = beijingDate(now);
    const yesterday = beijingDate(new Date(now.getTime() - 86_400_000));
    const cacheKey = `${today}:${yesterday}`;

    const cached = this.cache.get(cacheKey);
    if (cached && now.getTime() - cached.fetchedAt < AiNewsCandidates.CACHE_MS) {
      return cached.items;
    }

    // 两份文件并行读取，合并后去重
    const [rawToday, rawYesterday] = await Promise.all([
      this.reader.read(today),
      this.reader.read(yesterday),
    ]);

    const allEntries = [...parseEntries(rawToday), ...parseEntries(rawYesterday)];

    // 按 link 去重：先出现的优先
    const seen = new Set<string>();
    const unique = allEntries.filter((e) => {
      if (seen.has(e.link)) return false;
      seen.add(e.link);
      return true;
    });

    // 过滤：发布时间在 now 前 24 小时内，且评分不低于最低分
    const cutoff = now.getTime() - 86_400_000;
    const filtered = unique.filter((e) => {
      const pub = new Date(e.published).getTime();
      return pub > cutoff && pub <= now.getTime() && e.score >= this.minScore;
    });

    // 按分数降序，取前 MAX 条，id 从 1 连续编号
    filtered.sort((a, b) => b.score - a.score);
    const items: AiNewsCandidate[] = filtered
      .slice(0, AiNewsCandidates.MAX)
      .map((e, i) => ({ id: i + 1, ...e }));

    this.cache.set(cacheKey, { items, fetchedAt: now.getTime() });
    return items;
  }
}
