import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { canRecord, chunker, record } from './recorder';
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
