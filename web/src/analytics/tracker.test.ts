import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UsageTracker } from './tracker';

const send = vi.fn<(body: string, keepalive: boolean) => Promise<number>>();
let blocked = false;
let trackers: UsageTracker[] = [];
const make = () => {
  const tracker = new UsageTracker({ send, blocked: () => blocked, version: '2026.12.29' });
  trackers.push(tracker);
  return tracker;
};
const queue = (id = 'u1') => JSON.parse(localStorage.getItem(`usageQueue_${id}`) ?? '[]') as
  { id: string; name: string; at: string; session: string; seq: number; props: Record<string, unknown> }[];
const names = (id = 'u1') => queue(id).map((e) => e.name);
const sent = (i = 0) => JSON.parse(send.mock.calls[i][0]);
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const visibility = (state: 'hidden' | 'visible') => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
};
const copy = (t: UsageTracker, n = 1) => { for (let i = 0; i < n; i++) t.record('text_copied', { what: 'card' }); };

beforeEach(() => {
  localStorage.clear();
  blocked = false;
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-29T08:00:00Z'));
  send.mockReset();
  send.mockResolvedValue(204);
});
afterEach(() => {
  trackers.forEach((t) => t.stop());
  trackers = [];
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('队列和发送', () => {
  it('每条带编号、时间、会话、递增序号；30 秒发一次，收下了才删', async () => {
    const t = make();
    t.setAccount('u1', true);
    copy(t, 2);
    const [a, b] = queue();
    expect(a).toMatchObject({ name: 'text_copied', props: { what: 'card' }, at: '2026-12-29T08:00:00.000Z', seq: 0 });
    expect(b).toMatchObject({ seq: 1, session: a.session });
    expect(a.id).not.toBe(b.id);
    expect(a.session).toBe(t.headers['X-Session-Id']);
    expect(t.headers).toMatchObject({ 'X-Client-Platform': 'web', 'X-App-Version': '2026.12.29' });
    expect(send).not.toHaveBeenCalled();
    await tick(30_000);
    expect(sent()).toMatchObject({ platform: 'web', appVersion: '2026.12.29', language: expect.stringMatching(/^(zh|en)$/) });
    expect(sent().events).toEqual([a, b]);
    expect(queue()).toEqual([]);
  });
  it('攒够 20 条就发，一批最多 100 条', async () => {
    const t = make();
    t.setAccount('u1', true);
    copy(t, 20);
    await tick(0);
    expect(sent().events).toHaveLength(20);
    send.mockRejectedValue(new Error('offline'));
    copy(t, 130);
    await tick(0);
    send.mockClear();
    send.mockResolvedValue(204);
    await tick(30_000);
    expect(sent().events).toHaveLength(100);
    expect(sent(1).events).toHaveLength(30);
    expect(queue()).toEqual([]);
  });
  it('400 删掉；401、429、503 和断网都留着', async () => {
    const t = make();
    t.setAccount('u1', true);
    copy(t);
    for (const status of [401, 429, 503]) {
      send.mockResolvedValueOnce(status);
      await tick(30_000);
      expect(queue()).toHaveLength(1);
    }
    send.mockRejectedValueOnce(new Error('offline'));
    await tick(30_000);
    expect(queue()).toHaveLength(1);
    send.mockResolvedValueOnce(400);
    await tick(30_000);
    expect(queue()).toEqual([]);
  });
  it('最多 1000 条，丢最旧的', () => {
    send.mockRejectedValue(new Error('offline'));
    const t = make();
    t.setAccount('u1', true);
    copy(t, 1001);
    expect(queue()).toHaveLength(1000);
    expect(queue()[0].seq).toBe(1);
  });
  it('超过 7 天的，启动时删掉并写回（别的账号的也删）', () => {
    const old = { id: 'x', name: 'text_copied', at: '2026-12-21T00:00:00.000Z', session: 's', seq: 0, props: {} };
    localStorage.setItem('usageQueue_u1', JSON.stringify([old, { ...old, id: 'y', at: '2026-12-28T00:00:00.000Z' }]));
    localStorage.setItem('usageQueue_u2', JSON.stringify([old]));
    localStorage.setItem('usageQueue_u3', 'garbage');
    make().start();
    expect(queue().map((e) => e.id)).toEqual(['y']);
    expect(localStorage.getItem('usageQueue_u2')).toBeNull();
    expect(localStorage.getItem('usageQueue_u3')).toBeNull();
  });
  it('存不进去、发送出错都不往外抛', async () => {
    const t = make();
    t.setAccount('u1', true);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(() => copy(t)).not.toThrow();
    await tick(30_000);
  });
});

describe('账号', () => {
  it('按账号分开：换账号后不发上一个账号的，会话编号也换', async () => {
    const t = make();
    t.setAccount('u1', true);
    copy(t);
    t.setAccount(null, false);
    copy(t);
    expect(queue()).toHaveLength(1);
    t.setAccount('u2', true);
    copy(t);
    await tick(30_000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(sent().events).toEqual([expect.objectContaining({ seq: 0 })]);
    expect(sent().events[0].session).not.toBe(queue()[0].session);
    expect(names()).toEqual(['text_copied']);
  });
  it('别的标签页登录了另一个账号：这一页不发自己的队列', async () => {
    const a = make();
    a.setAccount('u1', true);
    copy(a);
    make().setAccount('u2', true);
    await tick(30_000);
    expect(send).not.toHaveBeenCalled();
    expect(names()).toEqual(['text_copied']);
  });
  it('正在用测试账户时不发，免得算到测试账户头上', async () => {
    const t = make();
    t.setAccount('u1', true);
    copy(t);
    blocked = true;
    await tick(30_000);
    expect(send).not.toHaveBeenCalled();
    expect(queue()).toHaveLength(1);
  });
  it('开关关掉（或测试账户）：清队列并停止入队；别的标签页的旧内容不会写回来', () => {
    const t = make();
    t.setAccount('u1', true);
    copy(t);
    t.setAccount('u1', false);
    expect(localStorage.getItem('usageQueue_u1')).toBeNull();
    copy(t);
    expect(queue()).toEqual([]);
    t.setAccount('u1', true);
    copy(t);
    expect(queue()).toHaveLength(1);
  });
  it('退出：发最后一批（含 signed_out），不等结果；之后清空', async () => {
    send.mockReturnValue(new Promise(() => {}));
    const t = make();
    t.setAccount('u1', true);
    copy(t);
    t.signingOut();
    expect(sent().events.map((e: { name: string }) => e.name)).toEqual(['text_copied', 'signed_out']);
    expect(send.mock.calls[0][1]).toBe(true);
    t.forgetAll();
    expect(localStorage.getItem('usageQueue_u1')).toBeNull();
  });
  it('主动退出：本机所有账号没发出的都清掉', () => {
    const t = make();
    t.setAccount('u1', true);
    copy(t);
    t.setAccount(null, false); // 登录失效：留着
    t.setAccount('u2', true);
    copy(t);
    t.forgetAll();
    expect(Object.keys(localStorage).filter((k) => k.startsWith('usage'))).toEqual([]);
  });
  it('开关关着：不留「最近登录的账号」', () => {
    const t = make();
    t.setAccount('u1', true);
    t.setAccount('u1', false);
    expect(localStorage.getItem('usageAccount')).toBeNull();
    t.setAccount('u1', true);
    expect(localStorage.getItem('usageAccount')).toBe('u1');
  });
  it('登录前只留打开和出错，登录后记到这个账号', () => {
    const t = make();
    t.start();
    t.record('app_error', { kind: 'js' });
    copy(t);
    t.pageChanged('/settings');
    t.setAccount('u1', true);
    expect(names()).toEqual(['app_open', 'app_error']);
    expect(queue()[0].props).toEqual({ source: 'web', cold: true });
  });
});

describe('离开过的页面', () => {
  // 离开期间可能在别处换了账号，页面要回到前台、读过资料才知道
  it('隐藏着的时候定时器不发；回来等 30 秒，攒够 20 条也不马上发', async () => {
    send.mockResolvedValue(503);
    const t = make();
    t.start();
    t.setAccount('u1', true);
    copy(t, 18);
    visibility('hidden');
    await tick(0);
    send.mockClear();
    send.mockResolvedValue(204);
    await tick(120_000);
    expect(send).not.toHaveBeenCalled();
    visibility('visible');
    copy(t, 5);
    await tick(29_000);
    expect(send).not.toHaveBeenCalled();
    await tick(1_000);
    expect(send).toHaveBeenCalled();
  });
});

describe('打开、离开和页面', () => {
  it('换页记 screen_view 带来处，同一页和清单外的不记', () => {
    const t = make();
    t.setAccount('u1', true);
    t.pageChanged('/');
    t.pageChanged('/');
    t.pageChanged('/task/99');
    t.pageChanged('/settings');
    expect(queue().map((e) => e.props)).toEqual([{ screen: '/' }, { screen: '/settings', from: '/' }]);
  });
  it('隐藏记 app_background 并立刻发；回来记 app_open', async () => {
    const t = make();
    t.start();
    t.setAccount('u1', true);
    await tick(12_000);
    visibility('hidden');
    expect(sent().events.at(-1)).toMatchObject({ name: 'app_background', props: { duration_s: 12 } });
    expect(send.mock.calls[0][1]).toBe(true);
    await tick(0);
    const session = t.headers['X-Session-Id'];
    visibility('visible');
    expect(queue()).toEqual([expect.objectContaining({ name: 'app_open', props: { source: 'web', cold: false }, session })]);
  });
  it('隐藏超过 30 分钟算新会话，seq 从 0 起，补一条正在看的页面', async () => {
    const t = make();
    t.start();
    t.setAccount('u1', true);
    t.pageChanged('/settings');
    const session = t.headers['X-Session-Id'];
    visibility('hidden');
    await tick(31 * 60_000);
    visibility('visible');
    expect(t.headers['X-Session-Id']).not.toBe(session);
    expect(queue().map((e) => [e.name, e.seq, e.props])).toEqual([
      ['app_open', 0, { source: 'web', cold: false }], ['screen_view', 1, { screen: '/settings' }],
    ]);
  });
});
