import test from 'node:test';
import assert from 'node:assert/strict';
import { SlidingWindowRateLimiter } from './rateLimiter';

test('SlidingWindowRateLimiter enforces per-key quota and resets after window', () => {
  const limiter = new SlidingWindowRateLimiter(2, 10_000);
  const t0 = 1_000_000;

  const r1 = limiter.check('1.2.3.4', t0);
  assert.equal(r1.allowed, true);
  assert.equal(r1.remaining, 1);

  const r2 = limiter.check('1.2.3.4', t0 + 1000);
  assert.equal(r2.allowed, true);
  assert.equal(r2.remaining, 0);

  const r3 = limiter.check('1.2.3.4', t0 + 2000);
  assert.equal(r3.allowed, false);
  assert.ok(r3.retryAfterSec >= 8);

  const r4 = limiter.check('1.2.3.4', t0 + 11_000);
  assert.equal(r4.allowed, true);
});
