export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSec: number;
}

export class SlidingWindowRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly hits = new Map<string, number[]>();

  constructor(maxRequests: number, windowMs: number) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  check(key: string, now = Date.now()): RateLimitResult {
    const windowStart = now - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((ts) => ts > windowStart);

    if (recent.length >= this.maxRequests) {
      const oldest = recent[0];
      const resetAt = oldest + this.windowMs;
      const retryAfterSec = Math.max(1, Math.ceil((resetAt - now) / 1000));
      this.hits.set(key, recent);
      return {
        allowed: false,
        remaining: 0,
        resetAt,
        retryAfterSec,
      };
    }

    recent.push(now);
    this.hits.set(key, recent);

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - recent.length),
      resetAt: now + this.windowMs,
      retryAfterSec: 0,
    };
  }
}
