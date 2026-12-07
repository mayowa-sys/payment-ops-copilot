import { test } from 'node:test';
import assert from 'node:assert/strict';
import { restorePrettyNewlines, verifyStripeWebhook, signatureHeader } from '../src/stripe/signature.js';

const SECRET = 'whsec_transporttest';
const event = {
  id: 'evt_1',
  object: 'event',
  data: {
    object: {
      id: 'pi_123',
      amount: 4900,
      metadata: { reference: 'PAY-718445', note: 'braces { [ , ] } and "quotes" and \\ slash\nline' },
      charges: [],
      last_payment_error: null,
      nested: [[1, 2], { a: {} }, 'x'],
    },
  },
  livemode: false,
};
const pretty = JSON.stringify(event, null, 2);
const stripped = (s) => s.replace(/\n/g, '');

test('restores the exact pretty-printed bytes after Forge strips newlines', () => {
  assert.equal(restorePrettyNewlines(stripped(pretty)), pretty);
});

test('accepts a Stripe-signed pretty body that arrives without newlines', () => {
  for (const body of [pretty, `${pretty}\n`]) {
    const header = signatureHeader(body, SECRET);
    assert.equal(verifyStripeWebhook(stripped(body), header, SECRET).ok, true);
  }
});

test('still accepts compact bodies as-is', () => {
  const body = JSON.stringify(event);
  assert.equal(verifyStripeWebhook(body, signatureHeader(body, SECRET), SECRET).ok, true);
});

test('restoring newlines does not let a tampered body through', () => {
  const header = signatureHeader(pretty, SECRET);
  const tampered = stripped(pretty).replace('4900', '9900');
  const r = verifyStripeWebhook(tampered, header, SECRET);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'signature does not match');
});

test('a stale timestamp is refused before any other candidate is tried', () => {
  const header = signatureHeader(pretty, SECRET, 1000);
  assert.equal(verifyStripeWebhook(stripped(pretty), header, SECRET).reason, 'timestamp outside the replay window');
});

import { alignToCapture } from '../src/stripe/normalize.js';
import { replay } from '../src/core/payment.js';

test('a dispute stamped in the capture second (Stripe 1s clock) follows the capture', () => {
  const events = [
    { eventId: 'dp_1:opened', type: 'dispute.opened', occurredAt: '2026-12-07T20:54:24.000Z' },
    { eventId: 'ch_1:attempt', type: 'charge.attempted', occurredAt: '2026-12-07T20:54:24.000Z' },
    { eventId: 'ch_1:succeeded', type: 'charge.succeeded', occurredAt: '2026-12-07T20:54:25.000Z', amount: 49 },
  ];
  const aligned = alignToCapture(events);
  assert.equal(aligned[0].occurredAt, '2026-12-07T20:54:25.001Z');
  const p = replay({ reference: 'PAY-1', amount: 49, currency: 'USD' }, aligned);
  assert.equal(p.state, 'disputed');
  assert.equal(p.anomalies.length, 0);
});

test('a dispute stamped well before any capture is still reported as an anomaly', () => {
  const events = [
    { eventId: 'dp_1:opened', type: 'dispute.opened', occurredAt: '2026-12-07T20:50:00.000Z' },
    { eventId: 'ch_1:succeeded', type: 'charge.succeeded', occurredAt: '2026-12-07T20:54:25.000Z', amount: 49 },
  ];
  assert.deepEqual(alignToCapture(events), events);
});

import { stripeOverrides } from '../src/stripe/normalize.js';
import { idempotencyKey } from '../src/core/service.js';

test('a newer PaymentIntent with the same reference supersedes the old one', () => {
  const old = { reference: 'PAY-8080', stripeId: 'pi_old', invoiceId: 'INV-8079', created: 100, amount: 80, currency: 'USD' };
  const fresh = { reference: 'PAY-8080', stripeId: 'pi_new', invoiceId: 'INV-8079', created: 200, amount: 80, currency: 'USD' };
  const o = stripeOverrides([fresh, old], { pi_old: [{ eventId: 're_1:requested', type: 'refund.requested' }], pi_new: [] });
  assert.equal(o.payments['PAY-8080'].stripeId, 'pi_new');
  assert.deepEqual(o.events['PAY-8080'], []);
});

test('the exactly-once key names the Stripe payment, not just the reference', () => {
  const a = idempotencyKey({ reference: 'PAY-8080', stripeId: 'pi_old', action: 'refund', amount: 80 });
  const b = idempotencyKey({ reference: 'PAY-8080', stripeId: 'pi_new', action: 'refund', amount: 80 });
  assert.notEqual(a, b);
  assert.equal(idempotencyKey({ reference: 'PAY-1002', action: 'refund', amount: 15000 }), 'exec:v3:PAY-1002:refund:15000');
});
