import { describe, it, expect } from 'vitest';
import { AudioQueue } from './audio-queue';

const buf = (...bytes: number[]) => Buffer.from(bytes);

async function take(queue: AudioQueue, count: number): Promise<Buffer[]> {
  const out: Buffer[] = [];
  const iterator = queue[Symbol.asyncIterator]();
  for (let i = 0; i < count; i++) {
    const result = await iterator.next();
    if (result.done) break;
    out.push(result.value);
  }
  return out;
}

describe('AudioQueue', () => {
  it('先推后取：按推入顺序拿到', async () => {
    const queue = new AudioQueue();
    queue.push(buf(1));
    queue.push(buf(2));
    expect(await take(queue, 2)).toEqual([buf(1), buf(2)]);
  });

  it('先取后推：等数据到来', async () => {
    const queue = new AudioQueue();
    const pending = take(queue, 1);
    queue.push(buf(9));
    expect(await pending).toEqual([buf(9)]);
  });

  it('close 之后：已缓存的先取完，然后结束', async () => {
    const queue = new AudioQueue();
    queue.push(buf(1));
    queue.close();
    const iterator = queue[Symbol.asyncIterator]();
    expect((await iterator.next()).value).toEqual(buf(1));
    expect((await iterator.next()).done).toBe(true);
  });

  it('正在等待时 close：迭代立即结束', async () => {
    const queue = new AudioQueue();
    const pending = queue[Symbol.asyncIterator]().next();
    queue.close();
    expect((await pending).done).toBe(true);
  });

  it('close 之后再推入的数据被丢弃', async () => {
    const queue = new AudioQueue();
    queue.close();
    queue.push(buf(1));
    expect(await take(queue, 1)).toEqual([]);
  });
});
