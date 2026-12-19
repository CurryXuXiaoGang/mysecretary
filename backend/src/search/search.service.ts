import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type SearchDepth = 'quick' | 'deep';

export interface SearchResultItem {
  title: string;
  url: string;
  content: string;
}

export class SearchError extends Error {
  constructor(message: string, readonly statusCode?: number) {
    super(message);
    this.name = 'SearchError';
  }
}

const TAVILY_URL = 'https://api.tavily.com/search';
const MAX_RESULTS = 5;

interface DepthSettings {
  tavilyDepth: 'basic' | 'advanced';
  perItemChars: number;
  totalChars: number;
  timeoutMs: number;
  defaultPoints: number;
}

const DEPTH_SETTINGS: Record<SearchDepth, DepthSettings> = {
  quick: { tavilyDepth: 'basic', perItemChars: 300, totalChars: 1500, timeoutMs: 10_000, defaultPoints: 15 },
  deep: { tavilyDepth: 'advanced', perItemChars: 1000, totalChars: 4000, timeoutMs: 20_000, defaultPoints: 30 },
};

@Injectable()
export class SearchService implements OnModuleInit {
  private readonly logger = new Logger(SearchService.name);

  constructor(private readonly configService: ConfigService) {}

  onModuleInit() {
    this.logger.log(this.isEnabled() ? '联网搜索：已启用' : '联网搜索：未启用（没有配置 tavily.api_key）');
  }

  private apiKey(): string | null {
    const key = this.configService.get<string>('tavily.api_key');
    if (typeof key !== 'string') return null;
    const trimmed = key.trim();
    return trimmed === '' || trimmed.startsWith('YOUR_') ? null : trimmed;
  }

  isEnabled(): boolean {
    return this.apiKey() !== null;
  }

  pointsFor(depth: SearchDepth): number {
    const configured = this.configService.get<number>(`search.points.${depth}`);
    return Number.isInteger(configured) && (configured as number) > 0 ? (configured as number) : DEPTH_SETTINGS[depth].defaultPoints;
  }

  async search(query: string, depth: SearchDepth): Promise<SearchResultItem[]> {
    const apiKey = this.apiKey();
    if (!apiKey) throw new SearchError('联网搜索未启用');

    const settings = DEPTH_SETTINGS[depth];
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), settings.timeoutMs);
    try {
      const response = await fetch(TAVILY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          query,
          search_depth: settings.tavilyDepth,
          max_results: MAX_RESULTS,
          include_answer: false,
          include_raw_content: false,
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new SearchError(`搜索服务返回 ${response.status}`, response.status);
      const body = (await response.json()) as { results?: unknown };
      const items = this.trim(body.results, settings);
      if (items.length === 0) throw new SearchError('没有搜到可用的结果');
      this.logger.log(`联网搜索完成 depth=${depth} results=${items.length} ms=${Date.now() - startedAt}`);
      return items;
    } catch (error) {
      const failure = this.toSearchError(error, controller.signal.aborted);
      this.logger.warn(`联网搜索失败 depth=${depth} status=${failure.statusCode ?? '-'} reason=${failure.message} ms=${Date.now() - startedAt}`);
      throw failure;
    } finally {
      clearTimeout(timer);
    }
  }

  private toSearchError(error: unknown, timedOut: boolean): SearchError {
    if (error instanceof SearchError) return error;
    return new SearchError(timedOut ? '搜索超时' : '搜索服务不可用');
  }

  private trim(raw: unknown, settings: DepthSettings): SearchResultItem[] {
    if (!Array.isArray(raw)) return [];
    const items: SearchResultItem[] = [];
    let used = 0;
    for (const entry of raw.slice(0, MAX_RESULTS)) {
      const r = entry as { title?: unknown; url?: unknown; content?: unknown };
      if (typeof r.url !== 'string' || typeof r.content !== 'string') continue;
      const room = settings.totalChars - used;
      if (room <= 0) break;
      const content = r.content.slice(0, Math.min(settings.perItemChars, room));
      used += content.length;
      items.push({ title: typeof r.title === 'string' ? r.title.slice(0, 100) : '', url: r.url.slice(0, 300), content });
    }
    return items;
  }
}
