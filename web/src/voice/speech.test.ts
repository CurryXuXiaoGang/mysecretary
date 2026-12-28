import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { setLang } from '../i18n';
import { inTest, resetSession, signIn } from '../testSession';
import { Speech, speak } from './speech';
import { fakeVoice, io, noVoice, settle, socket } from './testVoice';

let ends: [string, string | undefined][], phases: string[], texts: string[], speech: Speech;
const fetchMock = vi.fn();
const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const start = () => { speech = speak({ phase: (p) => phases.push(p), text: (x) => texts.push(x), end: (...x) => ends.push([x[0], x[1]]) }); };
// 点了麦克风、允许了、连上了
const recording = async () => { start(); io.allow(); await settle(); };
const ready = async () => { await recording(); socket().open(); socket().say({ type: 'ready' }); };
const partial = (text: string, segment = 0) => socket().say({ type: 'partial', segment, text });
const final = (text: string, segment = 0) => socket().say({ type: 'final', segment, text });
const mic = () => io.mics.at(-1)!;

beforeEach(() => {
  vi.useFakeTimers();
  setLang('zh', false);
  localStorage.clear();
  resetSession();
  signIn();
  fakeVoice();
  [ends, phases, texts] = [[], [], []];
  fetchMock.mockReset().mockImplementation(async () => new Response('{}'));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { speech.leave(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); noVoice(); });

describe('一次说话', () => {
  it('先拿到麦克风再连；连上之前录到的补发，之后边录边送；说完了先送零头再说停；收到全文就结束，麦克风和连接都关掉', async () => {
    start();
    expect([phases, io.sockets.length]).toEqual([[], 0]);
    io.allow();
    await settle();
    expect(phases).toEqual(['recording']);
    expect(socket().url).toBe('ws://localhost:3000/api/voice/transcribe');
    io.hear(1600);
    socket().open();
    expect(socket().sent).toEqual(['start']);
    socket().say({ type: 'ready' });
    io.hear(1600);
    io.hear(100);
    expect(socket().sent).toEqual(['start', 3200, 3200]);
    partial('明天');
    partial('明天下午');
    final('明天下午三点。');
    partial('开会', 1);
    expect(texts).toEqual(['明天', '明天下午', '明天下午三点。', '明天下午三点。开会']);
    speech.finish();
    expect([socket().sent, mic().on, phases]).toEqual([['start', 3200, 3200, 200, 'stop'], false, ['recording', 'finishing']]);
    socket().say({ type: 'done', text: '明天下午三点，开会。', reason: 'stop' });
    expect([ends, socket().readyState]).toEqual([[['明天下午三点，开会。', undefined]], 3]);
  });
  it('一段定稿以后，晚到的中间结果不再改它', async () => {
    await ready();
    final('三点。');
    partial('三');
    expect(texts.at(-1)).toBe('三点。');
  });
  it('测试账户里：地址带上 test=1', async () => {
    inTest();
    await recording();
    expect(socket().url).toBe('ws://localhost:3000/api/voice/transcribe?test=1');
  });
  it('结束以后迟到的消息、再点的结束和取消都不算；一次说话只报一次结果', async () => {
    await ready();
    speech.finish();
    socket().say({ type: 'done', text: '好', reason: 'stop' });
    const old = socket();
    old.say({ type: 'done', text: '迟到', reason: 'stop' });
    old.say({ type: 'error', code: 'busy' });
    old.drop();
    speech.finish();
    speech.cancel();
    await later(70_000);
    expect(ends).toEqual([['好', undefined]]);
  });
});

describe('等多久', () => {
  it('Scenario 网络慢：说完时还没连上，4 秒后才连上，录下的话补发，文字照样出来', async () => {
    await recording();
    io.hear(1600);
    speech.finish();
    await later(4000);
    expect(ends).toEqual([]);
    socket().open();
    socket().say({ type: 'ready' });
    expect(socket().sent).toEqual(['start', 3200, 'stop']);
    await later(2900);
    final('明天开会。');
    await later(200);
    expect(ends).toEqual([['明天开会。', undefined]]); // 从连上算起再等 3 秒，到时以已经收到的为准
  });
  it('说完了 10 秒还没连上：语音用不了，不说成没听清', async () => {
    await recording();
    speech.finish();
    await later(9900);
    expect(ends).toEqual([]);
    await later(200);
    expect(ends).toEqual([['', 'unavailable']]);
  });
  it('录着音 10 秒还没连上：不让人一直白说', async () => {
    await recording();
    await later(10_100);
    expect([ends, mic().on]).toEqual([[['', 'unavailable']], false]);
  });
  it('Scenario 说满 60 秒：自动结束，文字留下，提示到了上限；服务端先到上限也一样', async () => {
    await ready();
    partial('说了很久');
    await later(59_900);
    expect(phases).toEqual(['recording']);
    await later(200);
    expect([phases, socket().sent.at(-1)]).toEqual([['recording', 'finishing'], 'stop']);
    socket().say({ type: 'done', text: '说了很久。', reason: 'stop' });
    await ready();
    socket().say({ type: 'done', text: '服务端先到。', reason: 'max_duration' });
    expect(ends).toEqual([['说了很久。', 'limit'], ['服务端先到。', 'limit']]);
  });
  it('60 秒从真的开始录算：等用户点「允许」的时间不算', async () => {
    start();
    await later(50_000);
    io.allow();
    await settle();
    socket().open();
    socket().say({ type: 'ready' });
    await later(59_000);
    expect(ends).toEqual([]);
    expect(phases).toEqual(['recording']);
  });
});

describe('用不了', () => {
  it.each([
    ['Scenario 不允许使用麦克风', 'NotAllowedError', 'permission'], ['没有麦克风', 'NotFoundError', 'noMic'], ['麦克风打不开', 'NotReadableError', 'unavailable'],
  ])('%s：说明原因，不去连', async (_, name, trouble) => {
    start();
    io.deny(name);
    await settle();
    expect([ends, io.sockets.length]).toEqual([[['', trouble]], 0]);
  });
  it('旧版 Firefox 换算不了、声音脚本下载失败：说用不了，已经打开的麦克风关掉', async () => {
    for (const broken of [{ convert: () => { throw new DOMException('', 'NotSupportedError'); } }, { script: () => Promise.reject(new DOMException('', 'AbortError')) }]) {
      Object.assign(io, { script: () => Promise.resolve(), convert: () => {} }, broken);
      await recording();
      expect([ends.at(-1), mic().on, io.contexts.at(-1)!.closed, io.sockets.length]).toEqual([['', 'unavailable'], false, true, 0]);
    }
  });
  it('声音脚本下载卡住：打开麦克风 10 秒后说用不了，关掉麦克风，不一直开着；这时切走也马上关', async () => {
    io.script = () => new Promise(() => {});
    await recording();
    await later(9900);
    expect([ends, mic().on]).toEqual([[], true]);
    await later(200);
    expect([ends, mic().on]).toEqual([[['', 'unavailable']], false]);
    await recording();
    speech.hidden();
    expect([ends.length, mic().on]).toEqual([2, false]);
  });
  it('录到一半麦克风断开（拔掉、蓝牙断了）：不接着录空的，识别出来的留下', async () => {
    await ready();
    partial('明天下午');
    mic().unplug();
    expect([ends, mic().on]).toEqual([[['明天下午', 'noMic']], false]);
  });
  it.each([['busy', 'busy'], ['idle_timeout', 'noSound'], ['unavailable', 'unavailable'], ['别的', 'unavailable']])('服务端说 %s', async (code, trouble) => {
    await ready();
    socket().say({ type: 'error', code });
    expect([ends, mic().on]).toEqual([[['', trouble]], false]);
  });
  it('没听清：全文是空的，或者说完一直没有结果', async () => {
    await ready();
    speech.finish();
    socket().say({ type: 'done', text: '', reason: 'stop' });
    await ready();
    speech.finish();
    await later(3100);
    expect(ends).toEqual([['', 'empty'], ['', 'empty']]);
  });
  it.each([['连接断开', () => socket().drop()], ['系统说断网了', () => window.dispatchEvent(new Event('offline'))]])('Scenario 说到一半断网（%s）：已经识别出的留下', async (_, cut) => {
    await ready();
    partial('明天下午');
    cut();
    expect([ends, mic().on]).toEqual([[['明天下午', 'unavailable']], false]);
  });
  it('说完等结果时连接断了：有多少算多少', async () => {
    await ready();
    partial('明天下午');
    speech.finish();
    socket().drop();
    expect(ends).toEqual([['明天下午', undefined]]);
  });
});

describe('连不上', () => {
  const paths = () => fetchMock.mock.calls.map((c) => c[0]);
  it('Scenario 放了半小时再说话：先续期，再自动连一次，从头说的话都补发，看不到错误', async () => {
    await recording();
    io.hear(1600);
    socket().drop();
    await settle();
    expect([paths(), io.sockets.length]).toEqual([['/api/users/me'], 2]);
    io.hear(1600);
    socket().open();
    socket().say({ type: 'ready' });
    expect([socket().sent, ends]).toEqual([['start', 3200, 3200], []]);
  });
  it('说完了才发现登录过期：续期、再连，说过的话照样补发、出结果', async () => {
    await recording();
    io.hear(1600);
    speech.finish();
    socket().drop();
    await settle();
    socket().open();
    socket().say({ type: 'ready' });
    expect(socket().sent).toEqual(['start', 3200, 'stop']);
    socket().say({ type: 'done', text: '明天开会。', reason: 'stop' });
    expect(ends).toEqual([['明天开会。', undefined]]);
  });
  it('再连还是连不上：提示用不了，不再试第三次', async () => {
    await recording();
    socket().drop();
    await settle();
    socket().drop();
    await settle();
    expect([ends, io.sockets.length]).toEqual([[['', 'unavailable']], 2]);
  });
  it('网断了，普通请求也发不出去：提示用不了，不再连', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await recording();
    socket().drop();
    await settle();
    expect([ends, io.sockets.length]).toEqual([[['', 'unavailable']], 1]);
  });
  it('续期的时候点了取消：不再连', async () => {
    let answer!: (r: Response) => void;
    fetchMock.mockReturnValue(new Promise((r) => { answer = r; }));
    await recording();
    socket().drop();
    await settle();
    speech.cancel();
    answer(new Response('{}'));
    await settle();
    expect([ends, io.sockets.length]).toEqual([[['', undefined]], 1]);
  });
});

describe('不要了、离开', () => {
  it('取消：告诉服务端，一个字都不留', async () => {
    await ready();
    partial('明天');
    speech.cancel();
    expect([ends, socket().sent.at(-1), mic().on]).toEqual([[['', undefined]], 'cancel', false]);
  });
  it('说完了在等结果时点取消：一个字都不留；AudioContext 也关掉', async () => {
    await ready();
    partial('明天');
    speech.finish();
    speech.cancel();
    socket().say({ type: 'done', text: '明天开会。', reason: 'stop' });
    expect([ends, socket().sent.at(-1), io.contexts.at(-1)!.closed]).toEqual([[['', undefined]], 'cancel', true]);
  });
  it('还在问能不能用麦克风，就点了结束或取消：不录了，之后允许也不连', async () => {
    start();
    speech.finish();
    io.allow();
    await settle();
    expect([ends, phases, mic().on, io.sockets.length]).toEqual([[['', undefined]], [], false, 0]);
  });
  it('正在问能不能用麦克风时切走看一眼：不取消，回来点了允许就开始录；拿到麦克风时人还没回来，就不录了', async () => {
    const see = (state: string) => Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
    see('hidden');
    start();
    speech.hidden();
    see('visible');
    io.allow();
    await settle();
    expect([phases, ends]).toEqual([['recording'], []]);
    speech.leave();
    see('hidden');
    io.script = () => new Promise(() => {}); // 脚本还没下完也一样，马上关
    start();
    io.allow();
    await settle();
    expect([phases, mic().on, io.sockets.length]).toEqual([['recording'], false, 1]);
    see('visible');
  });
  it('离开这一页：马上停，识别出来的留下', async () => {
    await ready();
    partial('明天下午');
    speech.leave();
    expect([ends, mic().on, socket().readyState]).toEqual([[['明天下午', undefined]], false, 3]);
  });
});
