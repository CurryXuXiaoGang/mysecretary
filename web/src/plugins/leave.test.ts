import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { leave } from './leave';

describe('去第三方的页面', () => {
  const assign = vi.fn();
  let result: string;
  const go = () => { result = '还在等'; void leave('https://open.feishu.cn/x').then((r) => { result = String(r); }); };
  beforeEach(() => {
    assign.mockReset();
    vi.useFakeTimers();
    vi.stubGlobal('location', { assign });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('在当前标签页打开；还在加载时不算没走成', async () => {
    go();
    expect(assign.mock.calls).toEqual([['https://open.feishu.cn/x']]);
    await vi.advanceTimersByTimeAsync(9000);
    expect(result).toBe('还在等');
  });
  it('加载被停下：马上知道没走成', async () => {
    const navigation = new EventTarget();
    vi.stubGlobal('navigation', navigation);
    go();
    navigation.dispatchEvent(new Event('navigateerror'));
    await vi.advanceTimersByTimeAsync(0);
    expect(result).toBe('stopped');
  });
  it('上一次没等到结果、又去一次：浏览器取消上一次的通知，不算这一次被停下', async () => {
    const navigation = new EventTarget();
    vi.stubGlobal('navigation', navigation);
    go();
    await vi.advanceTimersByTimeAsync(10_000);
    assign.mockImplementation(() => { navigation.dispatchEvent(new Event('navigateerror')); }); // Chrome 在 assign 里面就发
    go();
    await vi.advanceTimersByTimeAsync(9000);
    expect(result).toBe('还在等');
    navigation.dispatchEvent(new Event('navigateerror')); // 这一次真的被停下
    await vi.advanceTimersByTimeAsync(0);
    expect(result).toBe('stopped');
  });
  it('10 秒后还在，也没有通知（加载很慢、对方没给内容、旧浏览器）：不知道结果', async () => {
    go();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(result).toBe('unknown');
  });
});
