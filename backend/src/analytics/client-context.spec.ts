import { describe, it, expect } from 'vitest';
import { clientContextMiddleware, currentClient } from './client-context';

const SESSION = '0b0e7b1c-52a4-4c5e-9d7b-3f4f7a1c2d3e';
const seen = (headers: Record<string, unknown>) => {
  let ctx: unknown;
  clientContextMiddleware({ headers } as never, {} as never, () => { ctx = currentClient(); });
  return ctx;
};

describe('请求上下文', () => {
  it('没有请求时是 null', () => {
    expect(currentClient()).toBeNull();
  });

  it('取三个头', () => {
    expect(seen({ 'x-session-id': SESSION, 'x-client-platform': 'ios', 'x-app-version': '1.0.0+12' }))
      .toEqual({ sessionId: SESSION, platform: 'ios', appVersion: '1.0.0+12', usageOff: false });
  });

  it('没带的是 null', () => {
    expect(seen({})).toEqual({ sessionId: null, platform: null, appVersion: null, usageOff: false });
  });

  it.each([['1.0.0', true], ['1.0.0+2', true], ['2026.12.29', true], ['zhangsan', false], ['1.0.0-beta', false], ['1.0', false]])('版本号 %s：收 %s', (v, ok) => {
    expect(seen({ 'x-app-version': v })).toMatchObject({ appVersion: ok ? v : null });
  });

  it('不合规的当没带，不影响请求', () => {
    expect(seen({ 'x-session-id': 'abc', 'x-client-platform': 'windows', 'x-app-version': 'a b' }))
      .toEqual({ sessionId: null, platform: null, appVersion: null, usageOff: false });
  });

  it('开发调试版带 X-Usage: off；别的值不算', () => {
    expect(seen({ 'x-usage': 'off' })).toMatchObject({ usageOff: true });
    expect(seen({ 'x-usage': 'on' })).toMatchObject({ usageOff: false });
  });

  it('异步调用链里保持不变，并发请求互不影响', async () => {
    const run = (platform: string, ms: number) => new Promise((resolve) => {
      clientContextMiddleware({ headers: { 'x-client-platform': platform } } as never, {} as never, async () => {
        await new Promise((r) => setTimeout(r, ms));
        resolve(currentClient()!.platform);
      });
    });
    expect(await Promise.all([run('web', 8), run('android', 1)])).toEqual(['web', 'android']);
  });
});
