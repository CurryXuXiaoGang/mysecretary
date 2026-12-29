import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { setLang } from '../i18n';
import { Message, User } from '../types';
import { MemoryRouter } from '../testRouter';
import { Chat } from './Chat';
import { ChatProvider, useChat } from './store';

// 聊天最下面插件在问的那句：没回之前不在记录里，回的第一句带上是在回答哪个插件
const json = (body: unknown) => new Response(JSON.stringify(body));
const saved = (id: string, role: 1 | 2, content: string): Message => ({ id, role, content, createdAt: new Date(Date.now() - 10_000 + Number(id)).toISOString() });
const Q = '今天体重多少？';
const fetchMock = vi.fn();
let history: Message[], balance: number, push: (e: object) => void, end: () => void, refuse: boolean, answered: boolean[], store: ReturnType<typeof useChat>;
const posts = () => fetchMock.mock.calls.filter((c) => c[1]?.method === 'POST').map((c) => JSON.parse(c[1].body));

beforeEach(() => {
  localStorage.clear();
  setLang('zh', false);
  [history, balance, refuse, answered] = [[saved('1', 2, '改好了')], 10, false, []];
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  fetchMock.mockReset().mockImplementation(async (url: string, init: RequestInit = {}) => {
    if (init.method === 'POST') {
      if (refuse) throw new TypeError('offline');
      return new Response(new ReadableStream({ start(c) { push = (e) => c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(e)}\n\n`)); end = () => c.close(); } }));
    }
    return json(url.startsWith('/api/chat/messages') ? history : url === '/api/billing/quota' ? { balance } : []);
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const question = { pluginId: 'u-1', text: Q, at: new Date().toISOString(), onAnswered: (yes: boolean) => answered.push(yes) };
function Page({ asking }: { asking: boolean }) {
  const chat = useChat();
  useEffect(() => { store = chat; });
  useEffect(() => { void chat.loadHistory(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <Chat user={{ id: 'u' } as User} hint={asking ? '回一句就行' : '有什么想安排的…'} question={asking ? question : undefined} />;
}
const view = (asking: boolean) => <MemoryRouter><ChatProvider><Page asking={asking} /></ChatProvider></MemoryRouter>;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r)); });
const show = async (asking = true) => { const v = render(view(asking)); await flush(); return v; };
const box = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const say = async (text: string) => { fireEvent.change(box(), { target: { value: text } }); await act(async () => { fireEvent.click(screen.getByRole('button', { name: '发送' })); }); };
// 消息区从上到下的字
const lines = () => [...document.querySelectorAll('.msgs .bubble, .msgs .error')].map((x) => (x.firstChild as HTMLElement).textContent);
const reply = async (...events: object[]) => { await act(async () => { events.forEach(push); end(); }); await flush(); };

describe('插件在问的那句', () => {
  it('没回之前画在最下面，和秘书说的话一样；没回就走，什么都不留', async () => {
    const { rerender } = await show();
    expect(lines()).toEqual(['改好了', Q]);
    expect(box().placeholder).toBe('回一句就行');
    rerender(view(false));
    expect(lines()).toEqual(['改好了']);
    expect(posts()).toEqual([]);
  });
  it('回一个数：问的那句留在上面，带上插件；存好以后只有一份，先后不变', async () => {
    const { rerender } = await show();
    await say('62.4');
    expect(posts()).toEqual([{ content: '62.4', inputType: 1, context: { type: 'plugin', pluginId: 'u-1' }, entry: 'chat' }]);
    expect(answered).toEqual([true]);
    rerender(view(false));
    expect(lines()).toEqual(['改好了', Q, '62.4', '▌']);
    history = [...history, saved('2', 2, Q), saved('3', 1, '62.4'), saved('4', 2, '记好了')];
    await reply({ type: 'text', content: '记好了' }, { type: 'done' });
    expect(lines()).toEqual(['改好了', Q, '62.4', '记好了']);
    await say('明天三点开会');
    expect(posts()[1]).toEqual({ content: '明天三点开会', inputType: 1, entry: 'chat' });
    await reply({ type: 'error', message: '出错了' });
    expect(answered).toEqual([true]); // 后来说的话出错，不再问一遍
  });
  it.each<[string, () => Promise<void>]>([
    ['没发出去', async () => { refuse = true; await say('62.4'); await flush(); }],
    ['秘书的回复出错了', async () => { await say('62.4'); await reply({ type: 'error', message: '出错了' }); }],
    ['回到一半断了', async () => { await say('62.4'); await reply({ type: 'text', content: '记' }); }],
  ])('%s：再问一次，再回还带着插件', async (_, fail) => {
    const { rerender } = await show();
    await fail();
    expect(answered).toEqual([true, false]);
    rerender(view(true));
    expect(lines().filter((x) => x === Q)).toHaveLength(2); // 回过的那次留在上面，下面再问一次
    expect(lines().at(-1)).toBe(Q);
    refuse = false;
    await say('62.5');
    expect(posts().at(-1)).toMatchObject({ content: '62.5', context: { type: 'plugin', pluginId: 'u-1' } });
  });
  it('秘书正在回别的话：还不能发，问的那句还在；回完再发，带着插件', async () => {
    await show();
    await act(async () => { void store.send('先说一句'); });
    fireEvent.change(box(), { target: { value: '62.4' } });
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect([posts().length, lines().at(-1), answered]).toEqual([1, Q, []]);
    history = [...history, saved('2', 1, '先说一句'), saved('3', 2, '好')];
    await reply({ type: 'text', content: '好' }, { type: 'done' });
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
    expect(posts()[1]).toMatchObject({ content: '62.4', context: { type: 'plugin', pluginId: 'u-1' } });
  });
  it('列表最后是每日卡片：停在最底下的那句问话，不停在卡片开头；没发出去的原因紧挨着问话', async () => {
    // jsdom 不排版：卡片在 400，整个 900 高，窗口 300
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return this.querySelector('.plugincard') ? 400 : 0; });
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(900);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(300);
    const card = { pluginId: 'ai-news', pluginName: '每日AI新闻', card: { blocks: [] } };
    const normal = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string, init: RequestInit) => (url === '/api/plugins/daily-cards' ? Promise.resolve(json([card])) : normal(url, init)));
    const { rerender } = await show();
    await act(async () => { await store.open({ id: 'u', morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00' } as User); });
    await flush();
    const order = () => [...document.querySelectorAll('.msgs .msg')].map((x) => (x.querySelector('.plugincard') ? '卡片' : (x.querySelector('.bubble')!.firstChild as HTMLElement).textContent));
    expect(order()).toEqual(['改好了', '卡片', Q]);
    expect(document.querySelector('.msgs')!.scrollTop).toBe(900);
    refuse = true;
    await say('62.4');
    await flush();
    rerender(view(true));
    const rows = [...document.querySelectorAll('.msgs > *')], error = document.querySelector('.msgs > .error')!;
    expect(rows.indexOf(error)).toBe(rows.length - 2); // 为什么没发出去，紧挨着再问的那句
  });
  it('点数不够：说清楚，问的那句再出现', async () => {
    const { rerender } = await show();
    await say('62.4');
    balance = 0;
    await reply({ type: 'error', code: 'insufficient_credits', message: '点数不足' });
    rerender(view(true));
    expect([answered, lines().at(-1)]).toEqual([[true, false], Q]);
    expect(document.body.textContent).toContain('点数不足，请在手机 App 里充值');
  });
});
