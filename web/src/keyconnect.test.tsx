import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from './App';
import { setLang } from './i18n';
import { leave } from './plugins/leave';
import { PluginDetail } from './plugins/types';
import css from './theme.css?raw';
import { MemoryRouter } from './testRouter';
import { resetSession, signIn } from './testSession';

vi.mock('./plugins/leave', () => ({ leave: vi.fn() }));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
const writes = () => fetchMock.mock.calls.filter((c) => (c[1].method ?? 'GET') !== 'GET').map((c) => `${c[1].method} ${c[0]}`);
const KEY = 'fake-api-key-0001';
const DETAIL = '/api/plugins/youdao-notes';
const INSTALL = `POST ${DETAIL}/installation`;
const SUBMIT = `POST ${DETAIL}/connection/key`;

const user = {
  id: 'u1', nickname: '阿明', assistantName: '小白', assistantAvatar: null, userAvatar: null, language: 'zh',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00',
  sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
  isTestAccount: false, canUseTestAccount: false,
};
const guide = { url: 'https://app.example.com/token', steps: ['第一步', '第二步'], label: 'API Key' };
let found: PluginDetail;
let me: typeof user; // 浏览器里现在登录的账号
let answer: () => Response; // 交密钥的结果

const flush = () => act(async () => { await new Promise((r) => setTimeout(r)); });
const open = async (extra: Partial<PluginDetail> = {}) => {
  Object.assign(found, extra);
  render(<MemoryRouter initialEntries={['/plugins/youdao-notes']}><App /></MemoryRouter>);
  await flush();
};
const input = () => screen.getByLabelText('API Key') as HTMLInputElement;
const agree = () => screen.getByRole('button', { name: '同意并连接有道云笔记' }) as HTMLButtonElement;
const type = (value: string) => act(async () => { fireEvent.change(input(), { target: { value } }); });
const submit = async () => { await act(async () => { fireEvent.click(agree()); }); await flush(); };
const stored = () => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, window.location.href]);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setLang('zh', false);
  resetSession();
  signIn();
  me = user;
  found = {
    id: 'youdao-notes', name: '有道云笔记', intro: '', icon: { glyph: '有', color: '#2F6BFF' }, needsAccount: true, hasDailyCard: false,
    installed: false, serviceName: '有道云笔记', connection: 'none', kind: 'plugin', mine: false, needsFix: false, hasPlan: false,
    description: '说明', dataLocation: '', willDo: [], cannotDo: [], keyGuide: guide,
  };
  answer = () => {
    found.connection = 'connected';
    return json({ connected: true });
  };
  fetchMock.mockReset().mockImplementation(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    if (url === DETAIL) return json(found);
    if (url === `${DETAIL}/installation`) {
      found.installed = method === 'POST';
      return json({ installed: found.installed });
    }
    if (url === `${DETAIL}/connection/key`) return answer();
    if (url === '/api/users/me') return json(me);
    if (url === '/api/plugins/builder') return json({ canCreate: false });
    if (url.startsWith('/api/chat/messages')) return json([]);
    return json({});
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('填密钥连接', () => {
  it('显示步骤、链接、遮住的输入框和提示；空着不能点', async () => {
    await open();
    expect(screen.getByRole('heading', { name: '怎么拿到密钥' })).toBeTruthy();
    expect(screen.getByText('第一步').closest('ol')!.children).toHaveLength(2);
    const link = screen.getByRole('link', { name: '打开有道云笔记取密钥的页面' });
    expect(link.getAttribute('href')).toBe(guide.url);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noreferrer');
    expect(screen.getByText('密钥只在这一页填，不要发到聊天里。它会加密保存，断开连接就删掉。')).toBeTruthy();
    expect(agree().disabled).toBe(true);
    await type('   ');
    expect(agree().disabled).toBe(true);
    expect(writes()).toEqual([]);
  });

  it('没装时先安装再交密钥，成功后显示已连接；密钥不留在浏览器里，不走授权跳转', async () => {
    await open();
    await type(` ${KEY} `);
    await submit();
    expect(writes().filter((w) => w.includes('youdao'))).toEqual([INSTALL, SUBMIT]);
    const body = fetchMock.mock.calls.find((c) => c[0] === `${DETAIL}/connection/key`)![1].body;
    expect(JSON.parse(body)).toEqual({ key: KEY });
    expect(screen.queryByLabelText('API Key')).toBeNull();
    expect(screen.getByRole('button', { name: '断开连接' })).toBeTruthy();
    expect(stored()).not.toContain(KEY);
    expect(leave).not.toHaveBeenCalled();
  });

  it('交成功了但重取详情失败：输入框清空', async () => {
    await open({ installed: true });
    answer = () => {
      fetchMock.mockImplementation(async () => { throw new TypeError('offline'); });
      return json({ connected: true });
    };
    await type(KEY);
    await submit();
    expect(input().value).toBe('');
  });

  it.each([[400, '密钥不对，请重新复制'], [502, '暂时连不上有道云笔记']])('%s：原样显示服务端的话，可以改了再交', async (status, message) => {
    await open({ installed: true });
    answer = () => json({ message }, status);
    await type(KEY);
    await submit();
    expect(screen.getByRole('alert').textContent).toBe(message);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(writes().filter((w) => w.includes('youdao'))).toEqual([SUBMIT]);
    expect(input().value).toBe(KEY);
    expect(agree().disabled).toBe(false);
  });

  it.each([false, true])('另一个窗口换了登录账号（已安装：%s）：什么都不写', async (installed) => {
    await open({ installed });
    await type(KEY);
    me = { ...user, id: 'u2' };
    await submit();
    expect(writes().filter((w) => w.includes('youdao'))).toEqual([]);
  });

  it.each([
    ['支持遮字样式', true, 'text', 'off'],
    ['不支持', false, 'password', 'new-password'],
  ])('浏览器%s：输入框不招来密码管理器，内容照样遮住', async (_, supported, inputType, autocomplete) => {
    const supports = vi.fn(() => supported);
    vi.stubGlobal('CSS', { supports });
    await open();
    expect(supports).toHaveBeenCalledWith('-webkit-text-security', 'disc');
    expect(input().type).toBe(inputType);
    expect(input().classList.contains('masked')).toBe(supported);
    expect(css).toMatch(/\.masked\{-webkit-text-security:disc\}/);
    expect(input().getAttribute('autocomplete')).toBe(autocomplete);
    expect(input().getAttribute('spellcheck')).toBe('false');
    expect(input().getAttribute('autocapitalize')).toBe('off');
    expect(input().getAttribute('autocorrect')).toBe('off');
  });

  it('需要重新连接时也是填密钥', async () => {
    await open({ installed: true, connection: 'needs_reauth' });
    expect(screen.getByText('授权已失效，需要重新连接有道云笔记')).toBeTruthy();
    expect(input()).toBeTruthy();
  });

  it('已经连上：不显示填密钥的区块', async () => {
    await open({ installed: true, connection: 'connected' });
    expect(screen.queryByText('怎么拿到密钥')).toBeNull();
  });

  it('不是 https 的地址不做成链接', async () => {
    await open({ keyGuide: { ...guide, url: 'javascript:alert(1)' } });
    expect(screen.queryByRole('link', { name: '打开有道云笔记取密钥的页面' })).toBeNull();
  });

  it('英文界面', async () => {
    setLang('en', true);
    await open();
    expect(screen.getByRole('heading', { name: 'How to get your key' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the 有道云笔记 page to get your key' })).toBeTruthy();
    expect(screen.getByText('Enter the key only on this page — never send it in chat. It is stored encrypted and deleted when you disconnect.')).toBeTruthy();
  });
});
