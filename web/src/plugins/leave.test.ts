import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { leave } from './leave';

describe('去第三方的页面', () => {
  const assign = vi.fn();
  let stayed: boolean;
  const go = () => { void leave('https://open.feishu.cn/x').then(() => { stayed = true; }); };
  beforeEach(() => {
    stayed = false;
    assign.mockReset();
    vi.useFakeTimers();
    vi.stubGlobal('location', { assign });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('在当前标签页打开；还在加载时不算没走成', async () => {
    go();
    expect(assign.mock.calls).toEqual([['https://open.feishu.cn/x']]);
    await vi.advanceTimersByTimeAsync(9000);
    expect(stayed).toBe(false);
  });
  it('加载被停下：马上知道没走成', async () => {
    const navigation = new EventTarget();
    vi.stubGlobal('navigation', navigation);
    go();
    navigation.dispatchEvent(new Event('navigateerror'));
    await vi.advanceTimersByTimeAsync(0);
    expect(stayed).toBe(true);
  });
  it('对方没给内容（204）这类没有通知的，或者旧浏览器：过一会儿也知道', async () => {
    go();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(stayed).toBe(true);
  });
});
