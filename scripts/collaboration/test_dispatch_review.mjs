import assert from 'node:assert/strict';
import test from 'node:test';
import { dispatchWithRetry } from './dispatch_review.mjs';

test('retries a busy native host before it reserves a send', async () => {
  const calls = [
    { status: 'waiting-to-dispatch', reason: 'DSH session is busy or unavailable' },
    { status: 'dsh-admitted', requestId: 'same-request' },
  ];
  const delays = [];
  const result = await dispatchWithRetry(async () => calls.shift(), async (ms) => delays.push(ms));
  assert.deepEqual(result, { status: 'dsh-admitted', requestId: 'same-request', deliveryChecks: 2 });
  assert.deepEqual(delays, [1000]);
});

test('checks a transient connection at most three times', async () => {
  const delays = [];
  const result = await dispatchWithRetry(
    async () => ({ status: 'waiting-to-dispatch', reason: 'fetch failed' }),
    async (ms) => delays.push(ms),
  );
  assert.equal(result.deliveryChecks, 3);
  assert.deepEqual(delays, [1000, 3000]);
});

test('leaves an uncertain send and a model mismatch for reconciliation', async () => {
  for (const expected of [
    { status: 'dsh-delivery-uncertain', reason: 'The operation was aborted due to timeout' },
    { status: 'waiting-to-dispatch', reason: 'Native DSH model does not match the review assignment' },
  ]) {
    const result = await dispatchWithRetry(async () => expected, async () => assert.fail('unexpected retry'));
    assert.deepEqual(result, { ...expected, deliveryChecks: 1 });
  }
});
