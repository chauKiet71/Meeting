/**
 * Hàng đợi bất đồng bộ: một bên `push` dần, bên kia `for await` lấy ra theo đúng thứ tự.
 * Dùng để nối các cụm âm thanh của một câu nói tới player trong lúc chúng còn đang được tạo.
 */
export class AsyncQueue<T> implements AsyncIterable<T> {
  private items: T[] = [];
  private waiting: ((r: IteratorResult<T>) => void) | null = null;
  private ended = false;

  push(item: T): void {
    if (this.ended) return;
    if (this.waiting) {
      const resolve = this.waiting;
      this.waiting = null;
      resolve({ value: item, done: false });
    } else {
      this.items.push(item);
    }
  }

  end(): void {
    this.ended = true;
    if (this.waiting) {
      const resolve = this.waiting;
      this.waiting = null;
      resolve({ value: undefined, done: true });
    }
  }

  async *[Symbol.asyncIterator](): AsyncIterator<T> {
    for (;;) {
      if (this.items.length) {
        yield this.items.shift()!;
        continue;
      }
      if (this.ended) return;
      const next = await new Promise<IteratorResult<T>>((resolve) => (this.waiting = resolve));
      if (next.done) return;
      yield next.value;
    }
  }
}

/**
 * Chạy `source` ngay lập tức (không đợi ai đọc) và đệm kết quả.
 * Nhờ vậy cụm sau được tạo giọng song song trong lúc cụm trước đang phát.
 */
export function startNow<T>(source: AsyncIterable<T>, onError: (e: unknown) => void): AsyncQueue<T> {
  const queue = new AsyncQueue<T>();
  void (async () => {
    try {
      for await (const item of source) queue.push(item);
    } catch (e) {
      onError(e);
    } finally {
      queue.end();
    }
  })();
  return queue;
}
