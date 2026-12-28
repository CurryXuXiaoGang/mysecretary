import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { canRecord, chunker, record } from './recorder';
import worklet from './pcm.worklet.js?raw';
import { fakeVoice, io, noVoice, settle } from './testVoice';

beforeEach(fakeVoice);
afterEach(() => { vi.unstubAllGlobals(); noVoice(); });

it('不管每次来多少，都凑成 100 毫秒一块（3200 字节），一个字节不多不少；最后的零头也交出来', () => {
  const chunks: Uint8Array[] = [], { add, rest } = chunker((c) => chunks.push(c));
  const all = Uint8Array.from({ length: 9000 }, (_, i) => i % 251);
  for (let from = 0, n = 2; from < all.length; from += n, n = (n * 3) % 1000 + 2) add(all.slice(from, from + n).buffer);
  expect(chunks.map((c) => c.length)).toEqual([3200, 3200]);
  rest();
  rest();
  expect(chunks.map((c) => c.length)).toEqual([3200, 3200, 2600]);
  expect(chunks.flatMap((c) => [...c])).toEqual([...all]);
});

it('麦克风的声音一块块交出来；停了以后关掉麦克风，不再交', async () => {
  const got: number[] = [];
  const mic = record((c) => got.push(c.length));
  io.allow();
  await settle();
  io.hear(1600);
  io.hear(800);
  expect(got).toEqual([3200]);
  mic.stop();
  await settle();
  expect([got, io.mics[0].on]).toEqual([[3200, 1600], false]);
  io.hear(1600);
  mic.stop();
  expect(got).toEqual([3200, 1600]);
});

it('还在问能不能用麦克风就停了：之后点了「允许」也马上关掉', async () => {
  const mic = record(() => {});
  mic.stop();
  io.allow();
  await settle();
  expect(io.mics.map((m) => m.on)).toEqual([false]);
});

it('拿到麦克风时声音停住了（iPhone 弹过权限框）：再启动一次；没停的不用', async () => {
  for (const state of ['suspended', 'running']) {
    io.state = state;
    const mic = record(() => {});
    io.allow();
    await settle();
    mic.stop();
  }
  expect(io.contexts.map((c) => c.resumed)).toEqual([2, 1]);
});

it('录的时候不让手机自动锁屏，停了就放开', async () => {
  const locks: { on: boolean }[] = [];
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => {
    const lock = { on: true, release: async () => { lock.on = false; } };
    locks.push(lock);
    return lock;
  } } });
  const mic = record(() => {});
  io.allow();
  await settle();
  expect(locks.map((l) => l.on)).toEqual([true]);
  mic.stop();
  record(() => {}).stop(); // 还没给就停了的，给了也马上放开
  await settle();
  expect(locks.map((l) => l.on)).toEqual([false, false]);
  Reflect.deleteProperty(navigator, 'wakeLock');
});

it('不让用、没有麦克风：started 失败，带着浏览器给的原因', async () => {
  const mic = record(() => {});
  io.deny('NotAllowedError');
  await expect(mic.started).rejects.toMatchObject({ name: 'NotAllowedError' });
});

it('浏览器不能录音时说不能', () => {
  expect(canRecord()).toBe(true);
  noVoice();
  expect(canRecord()).toBe(false);
});

it('声音转成 16 kHz 的 16 位整数：最大最小不溢出，超出的截住，坏的当成没声音，没有输入时什么都不给', () => {
  record(() => {}).stop();
  expect(io.contexts).toMatchObject([{ rate: 16000, closed: true }]); // 不写采样率的话，48 kHz 的会被当成 16 kHz 去识别
  type Processor = { port: { postMessage: (b: ArrayBuffer) => void }; process: (inputs: Float32Array[][]) => boolean };
  let Pcm!: new () => Processor;
  const Base = class { port = { postMessage: (b: ArrayBuffer) => { got.push([...new Int16Array(b)]); } }; };
  // oxlint-disable-next-line no-new-func
  new Function('registerProcessor', 'AudioWorkletProcessor', worklet)((_: string, x: new () => Processor) => { Pcm = x; }, Base);
  const got: number[][] = [], p = new Pcm();
  expect(p.process([[Float32Array.from([0, 1, -1, 0.5, 2, -9, NaN])]])).toBe(true);
  expect(p.process([[]])).toBe(true); // 浏览器还没接上麦克风
  expect(got).toEqual([[0, 32767, -32767, 16383, 32767, -32767, 0]]);
});
