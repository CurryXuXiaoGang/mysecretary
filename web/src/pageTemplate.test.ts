import { describe, it, expect } from 'vitest';
import { pageTemplate } from './pageTemplate';

describe('pageTemplate', () => {
  it('带编号的路径换成路由模板', () => {
    expect(pageTemplate('/task/8f2c1a')).toBe('/task/:id');
    expect(pageTemplate('/plugins/12')).toBe('/plugins/:id');
    expect(pageTemplate('/plugin/abc-def/')).toBe('/plugin/:id');
    expect(pageTemplate('/plugins/u-1/edit')).toBe('/plugins/:id/edit');
    expect(pageTemplate('/ask/u-1')).toBe('/ask/:id');
  });
  it('固定页面原样', () => {
    for (const p of ['/', '/settings', '/billing', '/review', '/feedback', '/about', '/onboarding', '/plugins', '/plugins/new']) expect(pageTemplate(p)).toBe(p);
    expect(pageTemplate('/settings/')).toBe('/settings');
  });
  it('不认识的一律 /', () => {
    for (const p of ['/nope', '/task', '/task/1/edit', '/settings/secret', '']) expect(pageTemplate(p)).toBe('/');
  });
});
