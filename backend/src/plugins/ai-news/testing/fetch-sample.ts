// 生成符合 ai-daily fetch-YYYY-MM-DD.json 格式的样例文件内容，只含测试需要的字段
export interface SampleEntry {
  title?: string;
  link?: string;
  published?: string;
  source?: string;
  score?: number;
  summary?: string;
}

export function makeFetchFile(date: string, entries: SampleEntry[]): object {
  return {
    meta: { date },
    entries: entries.map((e, i) => ({
      title: e.title ?? `AI 新闻样例 ${i + 1}`,
      link: e.link ?? `https://example.com/news/${date}-${i + 1}`,
      published: e.published ?? `${date}T10:00:00+08:00`,
      source: e.source ?? '测试来源',
      content: '(full content omitted)',
      tags: [],
      score: e.score ?? 80,
      summary: e.summary ?? `这是第 ${i + 1} 条样例新闻的摘要。`,
      fetched_at: `${date}T11:00:00+08:00`,
    })),
  };
}
