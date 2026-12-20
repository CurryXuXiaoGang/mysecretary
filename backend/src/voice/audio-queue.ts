// AWS SDK 要一个由它来「拉」的异步迭代器，而手机的音频是「推」过来的，这里做转换。
export class AudioQueue implements AsyncIterable<Buffer> {
  private readonly buffered: Buffer[] = [];
  private waiting: ((result: IteratorResult<Buffer>) => void) | null = null;
  private closed = false;

  push(chunk: Buffer): void {
    if (this.closed) return;
    if (this.waiting) {
      const resolve = this.waiting;
      this.waiting = null;
      resolve({ value: chunk, done: false });
      return;
    }
    this.buffered.push(chunk);
  }

  close(): void {
    this.closed = true;
    if (this.waiting) {
      const resolve = this.waiting;
      this.waiting = null;
      resolve({ value: undefined, done: true });
    }
  }

  [Symbol.asyncIterator](): AsyncIterator<Buffer> {
    return {
      next: () => {
        const chunk = this.buffered.shift();
        if (chunk) return Promise.resolve<IteratorResult<Buffer>>({ value: chunk, done: false });
        if (this.closed) return Promise.resolve<IteratorResult<Buffer>>({ value: undefined, done: true });
        return new Promise<IteratorResult<Buffer>>((resolve) => {
          this.waiting = resolve;
        });
      },
    };
  }
}
