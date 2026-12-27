import { HttpException } from '@nestjs/common';

const MAX_KEYS = 10_000;

/**
 * Не больше limit обращений с одним ключом за окно времени. Нужен там, где лимита по IP мало:
 * адрес берётся из X-Forwarded-For, и посетитель может его подменить.
 * Счётчики — в памяти процесса: на Vercel у каждого экземпляра API они свои.
 */
export class WindowLimiter {
  private readonly hits = new Map<string, { count: number; until: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly message: string,
  ) {}

  /** Учитывает обращение; сверх лимита — ошибка 429. */
  hit(key: string) {
    const now = Date.now();
    let entry = this.hits.get(key);
    if (!entry || entry.until <= now) {
      if (this.hits.size >= MAX_KEYS) this.prune(now);
      entry = { count: 0, until: now + this.windowMs };
      this.hits.set(key, entry);
    }
    if (++entry.count > this.limit) throw new HttpException(this.message, 429);
  }

  reset(key: string) {
    this.hits.delete(key);
  }

  /** Убирает истёкшие записи. Если их нет — самые старые, чтобы память не росла бесконечно. */
  private prune(now: number) {
    for (const [key, { until }] of this.hits) if (until <= now) this.hits.delete(key);
    for (const key of this.hits.keys()) {
      if (this.hits.size < MAX_KEYS) break;
      this.hits.delete(key);
    }
  }
}
