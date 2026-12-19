import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { Logger } from '@nestjs/common';
import { SearchService, SearchError } from './search.service';

const config = (map: Record<string, unknown>) =>
  ({ get: (key: string, def?: unknown) => map[key] ?? def }) as unknown as ConfigService;

const ok = (results: unknown) => ({ ok: true, status: 200, json: async () => ({ results }) });
const item = (content: string, i = 0) => ({ title: `标题${i}`, url: `https://example.com/${i}`, content });

describe('SearchService', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('isEnabled / pointsFor', () => {
    it.each([undefined, '', '   ', 'YOUR_TAVILY_API_KEY'])('密钥是 %j 时未启用', (key) => {
      expect(new SearchService(config({ 'tavily.api_key': key })).isEnabled()).toBe(false);
    });

    it('填了真实密钥才启用', () => {
      expect(new SearchService(config({ 'tavily.api_key': 'tvly-abc' })).isEnabled()).toBe(true);
    });

    it('点数默认快档 15、深档 30，配置了就用配置', () => {
      const defaults = new SearchService(config({}));
      expect(defaults.pointsFor('quick')).toBe(15);
      expect(defaults.pointsFor('deep')).toBe(30);
      const custom = new SearchService(config({ 'search.points.quick': 10, 'search.points.deep': 20 }));
      expect(custom.pointsFor('quick')).toBe(10);
      expect(custom.pointsFor('deep')).toBe(20);
    });

    it.each(['abc', 0, -3, 1.5, null])('点数配置是 %j 时回到默认值', (bad) => {
      const svc = new SearchService(config({ 'search.points.quick': bad, 'search.points.deep': bad }));
      expect(svc.pointsFor('quick')).toBe(15);
      expect(svc.pointsFor('deep')).toBe(30);
    });
  });

  describe('search', () => {
    const svc = () => new SearchService(config({ 'tavily.api_key': 'tvly-secret-key' }));

    it('未启用时直接抛错，不访问网络', async () => {
      await expect(new SearchService(config({})).search('明天天气', 'quick')).rejects.toMatchObject({ name: 'SearchError' });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('快档：basic、最多 5 条、不要原文和现成答案，带 Bearer 密钥', async () => {
      fetchMock.mockResolvedValue(ok([item('晴')]));
      await svc().search('明天北京天气', 'quick');

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('https://api.tavily.com/search');
      expect(init.method).toBe('POST');
      expect(init.headers.Authorization).toBe('Bearer tvly-secret-key');
      expect(JSON.parse(init.body)).toEqual({
        query: '明天北京天气',
        search_depth: 'basic',
        max_results: 5,
        include_answer: false,
        include_raw_content: false,
      });
    });

    it('深档：advanced', async () => {
      fetchMock.mockResolvedValue(ok([item('晴')]));
      await svc().search('比较几家驾校', 'deep');
      expect(JSON.parse(fetchMock.mock.calls[0][1].body).search_depth).toBe('advanced');
    });

    it('快档截断：最多 5 条，每条 ≤ 300 字，合计 ≤ 1500 字', async () => {
      fetchMock.mockResolvedValue(ok(Array.from({ length: 10 }, (_, i) => item('字'.repeat(500), i))));
      const results = await svc().search('q', 'quick');
      expect(results).toHaveLength(5);
      for (const r of results) expect(r.content.length).toBeLessThanOrEqual(300);
      expect(results.reduce((n, r) => n + r.content.length, 0)).toBeLessThanOrEqual(1500);
    });

    it('深档截断：每条 ≤ 1000 字，合计 ≤ 4000 字', async () => {
      fetchMock.mockResolvedValue(ok(Array.from({ length: 5 }, (_, i) => item('字'.repeat(2000), i))));
      const results = await svc().search('q', 'deep');
      for (const r of results) expect(r.content.length).toBeLessThanOrEqual(1000);
      expect(results.reduce((n, r) => n + r.content.length, 0)).toBeLessThanOrEqual(4000);
      expect(results).toHaveLength(4);
    });

    it('只保留标题、网址和摘要三个字段，丢弃缺少网址或摘要的结果', async () => {
      fetchMock.mockResolvedValue(ok([{ title: '甲', url: 'https://a.example', content: '内容', score: 0.9, raw_content: '全文' }, { title: '乙', content: '没有网址' }]));
      expect(await svc().search('q', 'quick')).toEqual([{ title: '甲', url: 'https://a.example', content: '内容' }]);
    });

    it('没有可用结果也算失败', async () => {
      fetchMock.mockResolvedValue(ok([]));
      await expect(svc().search('q', 'quick')).rejects.toMatchObject({ name: 'SearchError' });
    });

    it('搜索服务返回错误状态：抛 SearchError 并带状态码，错误里没有搜索词和密钥', async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 432, json: async () => ({ detail: 'echo 机密查询词 tvly-secret-key' }) });
      const error = await svc().search('机密查询词', 'quick').catch((e) => e);
      expect(error).toBeInstanceOf(SearchError);
      expect(error.statusCode).toBe(432);
      expect(error.message).not.toContain('机密查询词');
      expect(error.message).not.toContain('tvly-secret-key');
    });

    it('网络异常：统一成不带细节的 SearchError', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed: https://api.tavily.com/search?q=机密查询词'));
      const error = await svc().search('机密查询词', 'quick').catch((e) => e);
      expect(error).toBeInstanceOf(SearchError);
      expect(error.message).not.toContain('机密查询词');
    });

    it('快档 10 秒没有返回就中止，按超时处理', async () => {
      vi.useFakeTimers();
      fetchMock.mockImplementation(
        (_url: string, init: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
          }),
      );
      const pending = svc().search('q', 'quick');
      const assertion = expect(pending).rejects.toMatchObject({ name: 'SearchError', message: '搜索超时' });
      await vi.advanceTimersByTimeAsync(10_000);
      await assertion;
    });

    it('日志只记档位、条数、耗时，不含搜索词、结果内容、网址和密钥', async () => {
      const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      fetchMock.mockResolvedValueOnce(ok([item('机密摘要', 7)]));
      await svc().search('机密查询词', 'quick');
      fetchMock.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) });
      await svc().search('机密查询词', 'deep').catch(() => undefined);

      const logged = JSON.stringify([log.mock.calls, warn.mock.calls]);
      expect(logged).toContain('depth=quick');
      expect(logged).toContain('status=500');
      for (const secret of ['机密查询词', '机密摘要', 'example.com', 'tvly-secret-key']) expect(logged).not.toContain(secret);
    });
  });
});
