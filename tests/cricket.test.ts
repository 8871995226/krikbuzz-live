import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateRunRate,
  formatOvers,
  getBucketForRuns,
  isLegalDelivery,
  isOverLocked,
  scorePrediction,
} from '../server/cricket.ts';
import { ChatRateLimiter } from '../server/auth.ts';

describe('Cricket scoring engine', () => {
  it('formats overs using only legal balls (6 legal balls per over)', () => {
    assert.equal(formatOvers(0), '0.0');
    assert.equal(formatOvers(1), '0.1');
    assert.equal(formatOvers(5), '0.5');
    assert.equal(formatOvers(6), '1.0');
    assert.equal(formatOvers(14), '2.2');
    assert.equal(formatOvers(120), '20.0');
  });

  it('distinguishes legal deliveries from wides and no-balls', () => {
    assert.equal(isLegalDelivery('DOT'), true);
    assert.equal(isLegalDelivery('RUN'), true);
    assert.equal(isLegalDelivery('FOUR'), true);
    assert.equal(isLegalDelivery('SIX'), true);
    assert.equal(isLegalDelivery('WICKET'), true);
    assert.equal(isLegalDelivery('WIDE'), false);
    assert.equal(isLegalDelivery('NO_BALL'), false);
  });

  it('calculates run rate safely including zero legal balls', () => {
    assert.equal(calculateRunRate(0, 0), 0);
    assert.equal(calculateRunRate(1, 0), 0);
    assert.equal(calculateRunRate(6, 6), 6);
    assert.equal(calculateRunRate(15, 9), 10);
    assert.equal(calculateRunRate(10, 8), 7.5);
  });
});

describe('Prediction buckets, locking, and scoring', () => {
  it('maps over run totals to the exact required buckets', () => {
    assert.equal(getBucketForRuns(0), '0-5');
    assert.equal(getBucketForRuns(5), '0-5');
    assert.equal(getBucketForRuns(6), '6-10');
    assert.equal(getBucketForRuns(10), '6-10');
    assert.equal(getBucketForRuns(11), '11+');
    assert.equal(getBucketForRuns(24), '11+');
  });

  it('awards 10 points for exact match, 3 for adjacent bucket, 0 otherwise', () => {
    assert.deepEqual(scorePrediction('0-5', 4), { actualBucket: '0-5', points: 10 });
    assert.deepEqual(scorePrediction('0-5', 8), { actualBucket: '6-10', points: 3 });
    assert.deepEqual(scorePrediction('0-5', 14), { actualBucket: '11+', points: 0 });
    assert.deepEqual(scorePrediction('6-10', 3), { actualBucket: '0-5', points: 3 });
    assert.deepEqual(scorePrediction('6-10', 10), { actualBucket: '6-10', points: 10 });
    assert.deepEqual(scorePrediction('6-10', 12), { actualBucket: '11+', points: 3 });
    assert.deepEqual(scorePrediction('11+', 18), { actualBucket: '11+', points: 10 });
    assert.deepEqual(scorePrediction('11+', 7), { actualBucket: '6-10', points: 3 });
    assert.deepEqual(scorePrediction('11+', 2), { actualBucket: '0-5', points: 0 });
  });

  it('locks over predictions once the over starts or has already passed', () => {
    assert.equal(isOverLocked(1, 1, false, 1, 1), false);
    assert.equal(isOverLocked(1, 1, true, 1, 1), true);
    assert.equal(isOverLocked(1, 1, true, 1, 2), false);
    assert.equal(isOverLocked(1, 3, false, 1, 2), true);
    assert.equal(isOverLocked(2, 1, false, 1, 20), true);
  });
});

describe('Chat sliding-window rate limiter', () => {
  it('allows 5 messages within 10 seconds and blocks the 6th', () => {
    const limiter = new ChatRateLimiter(5, 10_000);
    const t0 = 1_000_000;
    for (let i = 0; i < 5; i++) {
      const res = limiter.check('user-1', t0 + i * 500);
      assert.equal(res.allowed, true);
    }
    const blocked = limiter.check('user-1', t0 + 3000);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterMs > 0);

    // Other user is independent
    assert.equal(limiter.check('user-2', t0 + 3000).allowed, true);

    // After 10 seconds elapse from first message, slot frees up
    const afterWindow = limiter.check('user-1', t0 + 10_001);
    assert.equal(afterWindow.allowed, true);
  });
});
