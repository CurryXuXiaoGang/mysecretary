import { describe, expect, it } from 'vitest';
import { cleanProps, EVENTS, PAGES } from './events';
import { pageTemplate } from '../pageTemplate';
// 用 ?raw 读：类型检查不必解析 web/ 以外的文件
import raw from '../../../backend/src/analytics/events.json?raw';

// 后端的事件清单是唯一的一份，网页这边多一个少一个都算错
const manifest = JSON.parse(raw) as {
  pages: string[];
  events: Record<string, { by: string; platforms: string[]; fields: Record<string, unknown> }>;
};

describe('事件清单', () => {
  it('事件名、字段和取值与后端清单里网页该记的一致', () => {
    const expected = Object.fromEntries(Object.entries(manifest.events)
      .filter(([, e]) => e.by === 'client' && e.platforms.includes('web'))
      .map(([name, e]) => [name, e.fields]));
    expect(EVENTS).toEqual(expected);
  });
  it('页面模板与后端清单一致，网页的路由都能换成清单里的模板', () => {
    expect([...PAGES].sort()).toEqual([...manifest.pages].sort());
    for (const path of ['/', '/settings', '/task/12', '/plugins/u-abc', '/plugin/ai-news', '/nowhere']) {
      expect(PAGES).toContain(pageTemplate(path));
    }
  });
  it('清单外的字段、取值和页面都丢掉，用户写的文字进不来', () => {
    expect(cleanProps('text_copied', { what: '我的秘密', text: '我的秘密' })).toEqual({});
    expect(cleanProps('screen_view', { screen: '/task/123', from: '/chat' })).toEqual({ from: '/chat' });
    expect(cleanProps('app_open', { source: 'web', cold: 'yes' })).toEqual({ source: 'web' });
    expect(cleanProps('app_background', { duration_s: -1 })).toEqual({});
    expect(cleanProps('app_background', { duration_s: 3 })).toEqual({ duration_s: 3 });
  });
});
