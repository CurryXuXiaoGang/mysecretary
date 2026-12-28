import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { NavigateFunction, Route, Routes, useNavigate } from 'react-router-dom';
import { ChatProvider } from './chat/store';
import { setLang } from './i18n';
import { Home } from './pages/Home';
import { TaskPage } from './pages/TaskPage';
import { MemoryRouter } from './testRouter';
import { resetSession, signIn } from './testSession';
import { User } from './types';
import { fakeSpeaker, fakeVoice, io, noVoice, settle, socket, speaker } from './voice/testVoice';

// 聊天框里说话、聊天上方的朗读。麦克风、连接和朗读都是假的
const json = (body: unknown) => new Response(JSON.stringify(body));
const task = { id: '5', level: 4, title: '牙医', description: '先听一遍 https://example.com/a，再跟读', periodStart: '2026-12-24', periodEnd: '2026-12-24', startTime: '15:00:00', endTime: null, status: 1, ancestors: [] };
const fetchMock = vi.fn();
let balance: number, wide: boolean, touch: boolean, account = 0, go: NavigateFunction;
let answer: (reply?: string) => Promise<void>; // 秘书回了什么；不给就是出错
const posts = () => fetchMock.mock.calls.filter((c) => c[1]?.method === 'POST').map((c) => JSON.parse(c[1].body));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date(2026, 11, 24, 9));
  [balance, wide, touch] = [10, true, false];
  localStorage.clear();
  setLang('zh', false);
  resetSession();
  signIn();
  fakeVoice();
  fakeSpeaker();
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('hover') ? touch : wide, addEventListener() {}, removeEventListener() {} }));
  fetchMock.mockReset().mockImplementation(async (url: string, init: RequestInit = {}) => {
    if (init.method === 'POST') return new Response(new ReadableStream({ start(c) {
      const push = (e: object) => c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(e)}\n\n`));
      answer = async (reply) => {
        await act(async () => { if (reply) { push({ type: 'text', content: reply }); push({ type: 'done' }); } else push({ type: 'error', message: '回复失败了' }); c.close(); });
        await settle();
      };
    } }));
    if (url.startsWith('/api/billing')) return json({ balance });
    if (url.startsWith('/api/tasks/5')) return json(task);
    return json(url.includes('/tasks') ? { tasks: [], marks: {} } : []);
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); noVoice(); });

const Probe = () => { const navigate = useNavigate(); useEffect(() => { go = navigate; }, [navigate]); return null; };
const show = async (at = '/') => {
  const me = { id: `v${++account}`, assistantName: '小白', morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00' } as User;
  render(
    <MemoryRouter initialEntries={[at]}>
      <ChatProvider>
        <Routes><Route path="/" element={<Home user={me} />} /><Route path="/task/:id" element={<TaskPage user={me} />} /><Route path="*" element={<p>别处</p>} /></Routes>
        <Probe />
      </ChatProvider>
    </MemoryRouter>,
  );
  await settle();
};
const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const input = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const query = (name: string) => screen.queryByRole('button', { name });
const tap = async (name: string) => { await later(600); await act(async () => { fireEvent.click(button(name)); }); await settle(); };
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const text = () => document.body.textContent!;
const allow = async () => { io.allow(); await settle(); };
const server = (message: object) => act(async () => socket().say(message));
// 点麦克风、允许、连上，开始说
const speak = async () => {
  await tap('语音输入');
  await allow();
  await act(async () => socket().open());
  await server({ type: 'ready' });
};
const heard = (said: string) => server({ type: 'partial', segment: 0, text: said });
const done = (said: string) => server({ type: 'done', text: said, reason: 'stop' });
const tab = (state: string) => act(async () => {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
});

describe('点一下开始说，再点一下结束', () => {
  it('Scenario 边说边出字：接在原有的字后面；这时输入框只读、不能发；说完放进最终的文字，不自动发', async () => {
    await show();
    type('帮我');
    await speak();
    expect(text()).toContain('正在录音 0 秒');
    await heard('明天下午');
    expect([input().value, input().readOnly, button('发送').disabled]).toEqual(['帮我明天下午', true, true]);
    fireEvent.keyDown(input(), { key: 'Enter', keyCode: 13 });
    await later(2000);
    expect(text()).toContain('正在录音 2 秒');
    await tap('说完了');
    expect([text().includes('正在整理…'), button('说完了').disabled, io.mics[0].on]).toEqual([true, true, false]);
    await done('明天下午三点开会。');
    expect([input().value, input().readOnly, posts(), query('取消')]).toEqual(['帮我明天下午三点开会。', false, [], null]);
    expect(document.activeElement).toBe(input()); // 接着改，或者直接按回车发
  });
  it('Scenario 第一次使用：点了允许直接开始录，秒数从开始录算起', async () => {
    await show();
    await tap('语音输入');
    expect(text()).toContain('正在打开麦克风…');
    await later(8000);
    await allow();
    expect(text()).toContain('正在录音 0 秒');
    expect(io.asked).toBe(1);
  });
  it('双击只算一次：开始时双击不会马上又结束，结束时双击不会又开始', async () => {
    await show();
    const twice = async (name: string) => { await later(600); for (let i = 0; i < 2; i++) await act(async () => { fireEvent.click(document.querySelector('.mic')!); }); expect(query(name)).toBeNull(); await settle(); };
    await twice('语音输入');
    await allow();
    await act(async () => socket().open());
    await server({ type: 'ready' });
    await twice('正在录音');
    await done('好的。');
    await settle();
    expect([input().value, io.asked]).toEqual(['好的。', 1]);
  });
  it('点数是 0：麦克风点不了；浏览器不能录音：不显示麦克风', async () => {
    balance = 0;
    await show();
    expect(button('语音输入').disabled).toBe(true);
    cleanup();
    noVoice();
    balance = 10;
    await show();
    expect(query('语音输入')).toBeNull();
  });
  it('Scenario 任务详情页：说的是这条任务，和打字发一样', async () => {
    await show('/task/5');
    await speak();
    await tap('说完了');
    await done('推迟一小时。');
    await tap('发送');
    expect(posts()).toEqual([{ content: '推迟一小时。', inputType: 2, context: { type: 'task', taskId: '5' } }]);
  });
  it('触屏上说完了不弹键盘', async () => {
    touch = true;
    await show();
    await speak();
    await tap('说完了');
    await done('好。');
    expect(document.activeElement).not.toBe(input());
  });
});

describe('标成语音输入', () => {
  const kinds = () => posts().map((p) => [p.content, p.inputType]);
  const say = async (said: string) => { await speak(); await tap('说完了'); await done(said); };
  it('Scenario 改几个字再发：标成语音；下一条打字的不是', async () => {
    await show();
    await say('明天三点开会');
    type('明天四点开会');
    await tap('发送');
    await answer('好的');
    type('谢谢');
    await tap('发送');
    expect(kinds()).toEqual([['明天四点开会', 2], ['谢谢', 1]]);
  });
  it('清空了重新打字：不算；说了又取消：不算；原来有说过的、再说一次取消：还算', async () => {
    await show();
    await say('说错了');
    type('');
    type('打字的');
    await tap('发送');
    await answer('好的');
    type('也是打字的');
    await speak();
    await heard('没用的');
    await tap('取消');
    await tap('发送');
    await answer('好的');
    await say('说过的');
    await speak();
    await tap('取消');
    await tap('发送');
    expect(kinds()).toEqual([['打字的', 1], ['也是打字的', 1], ['说过的', 2]]);
  });
});

describe('取消、切走和离开', () => {
  it('Scenario 取消：回到说之前的样子，不发', async () => {
    await show();
    type('帮我');
    await speak();
    await heard('明天');
    await tap('取消');
    expect([input().value, posts(), io.mics[0].on, text().includes('正在录音')]).toEqual(['帮我', [], false, false]);
  });
  it('Scenario 切到别的标签页：麦克风关掉，识别出来的在输入框里', async () => {
    await show();
    await speak();
    await heard('明天下午');
    await tab('hidden');
    expect(io.mics[0].on).toBe(false);
    await done('明天下午三点。');
    await tab('visible');
    expect(input().value).toBe('明天下午三点。');
  });
  it('Scenario 说到一半去了设置页：离开时就关掉麦克风，回来识别出来的还在，也还算语音', async () => {
    await show();
    await speak();
    await heard('明天下午');
    await act(async () => { await go('/settings'); });
    expect([text(), io.mics[0].on]).toEqual(['别处', false]);
    await act(async () => { await go(-1); });
    await settle();
    expect(input().value).toBe('明天下午');
    await tap('发送');
    expect(posts()[0].inputType).toBe(2);
  });
  it('手机宽度：在「聊天」里说到一半点「日历」，文字还在那边的输入框里', async () => {
    wide = false;
    await show();
    await speak();
    await heard('明天下午');
    await tap('日历');
    expect([input().value, io.mics[0].on, text().includes('正在录音')]).toEqual(['明天下午', false, false]);
  });
});

describe('语音用不了时说明原因', () => {
  it.each([
    ['Scenario 不允许使用麦克风', async () => io.deny('NotAllowedError'), '需要麦克风权限才能语音输入，请在浏览器里允许'],
    ['没有麦克风', async () => io.deny('NotFoundError'), '没有找到麦克风，接上后再试'],
  ])('%s：说清楚，输入框不变', async (_, refuse, reason) => {
    await show();
    type('帮我');
    await tap('语音输入');
    await refuse();
    await settle();
    expect([text().includes(reason), input().value, posts()]).toEqual([true, '帮我', []]);
    type('帮我记');
    expect(text()).not.toContain(reason); // 接着打字就收起来
  });
  it.each([
    ['Scenario 手机正在说话', { type: 'error', code: 'busy' }, '语音服务繁忙，请稍后再试或改用键盘输入'], ['没送出声音', { type: 'error', code: 'idle_timeout' }, '没听到声音，请再说一次'],
    ['识别出错', { type: 'error', code: 'unavailable' }, '语音识别暂时不可用，请改用键盘输入'], ['没听清', { type: 'done', text: '', reason: 'stop' }, '没听清，请再说一次'],
    ['到 60 秒', { type: 'done', text: '说了很久', reason: 'max_duration' }, '已达到 60 秒上限'],
  ])('%s', async (_, message, reason) => {
    await show();
    await speak();
    await server(message);
    expect(text()).toContain(reason);
    await tap('语音输入');
    expect(text()).not.toContain(reason); // 再点一次就收起来
  });
  it('Scenario 说到一半断网：识别出的留在输入框里，说明用不了；界面是英文就用英文说', async () => {
    setLang('en', false);
    await show();
    await tap('Voice input');
    await allow();
    await act(async () => socket().open());
    await server({ type: 'ready' });
    await heard('明天下午');
    await act(async () => { window.dispatchEvent(new Event('offline')); });
    expect([input().value, text().includes('Voice recognition is temporarily unavailable. Use the keyboard instead.')]).toEqual(['明天下午', true]);
  });
});

describe('朗读回复', () => {
  const ask = async (reply?: string) => { type('明天有什么安排'); await tap('发送'); await answer(reply); };
  const said = () => speaker.said.filter(Boolean);
  const aloud = () => button('朗读').getAttribute('aria-pressed');
  it('Scenario 默认不出声；打开后读回复；重新打开页面还是打开的；关掉就不读', async () => {
    await show();
    await ask('有两件事');
    expect([aloud(), said()]).toEqual(['false', []]);
    await tap('朗读');
    await ask('明天没有安排');
    expect([aloud(), said()]).toEqual(['true', ['明天没有安排']]);
    cleanup();
    await show();
    expect(aloud()).toBe('true');
    await tap('朗读');
    await ask('又一条');
    expect(said()).toEqual(['明天没有安排']);
    expect(posts().every((p) => !('voice' in p))).toBe(true);
  });
  it('出错的回复不读；用户看不到聊天时到的不读，回来也不补', async () => {
    await show();
    await tap('朗读');
    await ask();
    type('再问');
    await tap('发送');
    await tab('hidden');
    await answer('后台到的');
    await tab('visible');
    expect(said()).toEqual([]);
  });
  it('Scenario 读到一半要说话：马上停，录完不接着读；录音时到的回复不读', async () => {
    await show();
    await tap('朗读');
    type('第一句');
    await tap('发送');
    const before = speaker.stopped;
    await speak();
    expect(speaker.stopped).toBeGreaterThan(before);
    await answer('录音时到的');
    await tap('说完了');
    await done('第二句');
    expect(said()).toEqual([]);
    await tap('发送');
    await answer('这条要读');
    expect(said()).toEqual(['这条要读']);
  });
  it('在别的标签页关掉了：回来时开关跟着变', async () => {
    await show();
    await tap('朗读');
    await tab('hidden');
    localStorage.removeItem('readAloud');
    await tab('visible');
    expect(aloud()).toBe('false');
  });
  it('离开聊天、切到别的标签页：停', async () => {
    await show();
    await tap('朗读');
    let before = speaker.stopped;
    await tab('hidden');
    expect(speaker.stopped).toBe(before + 1);
    await tab('visible');
    before = speaker.stopped;
    await act(async () => { await go('/settings'); });
    expect(speaker.stopped).toBeGreaterThan(before);
  });
  it('Scenario 只有联网的声音：开关还是关着，说明原因；不能朗读的浏览器不显示开关', async () => {
    speaker.voices = [{ name: 'Google 普通话', lang: 'zh-CN', localService: false }];
    await show();
    await tap('朗读');
    expect([aloud(), text().includes('这台设备没有能在本机朗读的声音')]).toEqual(['false', true]);
    cleanup();
    Reflect.deleteProperty(window, 'speechSynthesis');
    await show();
    expect(query('朗读')).toBeNull();
  });
});

it('Scenario 方案任务的参考链接：只有 https:// 开头的能点，到中文标点为止，在新标签页打开；别的原样', async () => {
  await show('/task/5');
  const link = screen.getByRole('link', { name: 'https://example.com/a' });
  expect([link.getAttribute('href'), link.getAttribute('target'), link.getAttribute('rel')]).toEqual(['https://example.com/a', '_blank', 'noopener noreferrer']);
  expect(link.closest('p')!.textContent).toBe('先听一遍 https://example.com/a，再跟读');
});
