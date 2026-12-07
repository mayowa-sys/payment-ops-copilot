import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replay, STATES } from '../src/core/payment.js';
import { evaluate, assertAllowed, findDoubleCharges } from '../src/core/policy.js';
import { createMockProvider } from '../src/core/mockProvider.js';
import { buildContext, executeAction, extractReference, memoryStore, idempotencyKey } from '../src/core/service.js';

const provider = createMockProvider();
const NOW = new Date('2026-12-04T12:00:00Z');
const ctx = (ref, now = NOW) => buildContext(provider, ref, now);
const decision = (c, action) => c.decisions.find((d) => d.action === action);

test('duplicate and out-of-order webhooks resolve to one success', () => {
  const c = ctx('PAY-6001');
  assert.equal(c.payment.state, STATES.SUCCEEDED);
  assert.equal(c.payment.captured, 9000);
  assert.deepEqual(c.payment.duplicateEvents, ['e15', 'e15']);
  assert.ok(c.flags.includes('duplicate_webhooks'));
  assert.equal(c.recommendation.action, 'none');
});

test('double charge: the later payment is flagged and a full refund is recommended', () => {
  const c = ctx('PAY-1002');
  assert.ok(c.flags.includes('double_charge'));
  assert.equal(c.recommendation.action, 'refund');
  assert.equal(c.recommendation.amount, 15000);
  // The original payment is not the duplicate.
  assert.ok(!ctx('PAY-1001').flags.includes('double_charge'));
});

test('soft decline is retryable after backoff', () => {
  const c = ctx('PAY-2001');
  assert.equal(c.payment.state, STATES.FAILED_SOFT);
  assert.equal(decision(c, 'retry_charge').allowed, true);
  assert.equal(c.recommendation.action, 'retry_charge');
});

test('soft decline retry is blocked inside the backoff window', () => {
  const soon = new Date('2026-12-01T09:00:00Z'); // 1h after the attempt, backoff is 24h
  const c = ctx('PAY-2001', soon);
  assert.equal(decision(c, 'retry_charge').allowed, false);
  assert.equal(c.recommendation.action, 'wait');
});

test('hard decline is never retried', () => {
  const c = ctx('PAY-3001');
  assert.equal(c.payment.state, STATES.FAILED_HARD);
  assert.equal(decision(c, 'retry_charge').allowed, false);
  assert.match(decision(c, 'retry_charge').reason, /Hard decline/);
  assert.equal(c.recommendation.action, 'escalate');
});

test('refund is blocked while a dispute is open', () => {
  const c = ctx('PAY-4001');
  assert.equal(c.payment.state, STATES.DISPUTED);
  assert.equal(decision(c, 'refund').allowed, false);
  assert.throws(() => assertAllowed(c, 'refund', 1000), /dispute/);
});

test('provider paid but invoice open: sync the invoice instead of charging again', () => {
  const c = ctx('PAY-5001');
  assert.equal(c.recommendation.action, 'mark_invoice_paid');
});

test('retry is blocked when another payment already paid the invoice', () => {
  const p = createMockProvider({
    payments: { 'PAY-7001': { reference: 'PAY-7001', invoiceId: 'INV-501', amount: 15000, currency: 'NGN' } },
    events: {
      'PAY-7001': [
        { eventId: 'x1', type: 'charge.attempted', occurredAt: '2026-12-01T00:00:00Z' },
        { eventId: 'x2', type: 'charge.failed', occurredAt: '2026-12-01T00:00:01Z', declineCode: 'insufficient_funds' },
      ],
    },
  });
  const c = buildContext(p, 'PAY-7001', NOW);
  assert.equal(decision(c, 'retry_charge').allowed, false);
  assert.match(decision(c, 'retry_charge').reason, /double-charge/);
});

test('invalid transitions are ignored and reported, not applied', () => {
  const r = replay({ reference: 'R', invoiceId: 'I', amount: 100, currency: 'NGN' }, [
    { eventId: 'a', type: 'refund.succeeded', occurredAt: '2026-12-01T00:00:00Z', amount: 100 },
    { eventId: 'b', type: 'charge.attempted', occurredAt: '2026-12-01T00:00:01Z' },
  ]);
  assert.equal(r.refunded, 0);
  assert.equal(r.state, STATES.PROCESSING);
  assert.equal(r.anomalies[0].kind, 'invalid_transition');
});

test('partial then full refund moves through the right states', () => {
  const base = [
    { eventId: '1', type: 'charge.attempted', occurredAt: '2026-12-01T00:00:00Z' },
    { eventId: '2', type: 'charge.succeeded', occurredAt: '2026-12-01T00:00:01Z', amount: 100 },
    { eventId: '3', type: 'refund.requested', occurredAt: '2026-12-01T01:00:00Z', amount: 40 },
    { eventId: '4', type: 'refund.succeeded', occurredAt: '2026-12-01T01:00:05Z', amount: 40 },
  ];
  const p = { reference: 'R', invoiceId: 'I', amount: 100, currency: 'NGN' };
  const partial = replay(p, base);
  assert.equal(partial.state, STATES.PARTIALLY_REFUNDED);
  assert.equal(decision(evaluate(partial), 'refund').maxAmount, 60);

  const full = replay(p, [
    ...base,
    { eventId: '5', type: 'refund.requested', occurredAt: '2026-12-01T02:00:00Z', amount: 60 },
    { eventId: '6', type: 'refund.succeeded', occurredAt: '2026-12-01T02:00:05Z', amount: 60 },
  ]);
  assert.equal(full.state, STATES.REFUNDED);
  assert.equal(decision(evaluate(full), 'refund').allowed, false);
});

test('refund above the refundable amount is blocked', () => {
  assert.throws(() => assertAllowed(ctx('PAY-1002'), 'refund', 15001), /exceeds/);
});

test('executeAction runs once per idempotency key', async () => {
  const store = memoryStore();
  const args = { reference: 'PAY-1002', action: 'refund', amount: 15000, actor: 'agent' };
  const perform = async () => ({ simulated: true });
  const first = await executeAction(provider, store, args, NOW, perform);
  const second = await executeAction(provider, store, args, NOW, perform);
  assert.equal(first.replayed, false);
  assert.equal(second.replayed, true);
  assert.equal(first.simulated, true);
});

test('executeAction refuses blocked actions', async () => {
  await assert.rejects(
    executeAction(provider, memoryStore(), { reference: 'PAY-3001', action: 'retry_charge' }, NOW),
    /Hard decline/,
  );
});

test('findDoubleCharges ignores fully refunded duplicates', () => {
  const p = { reference: 'A', invoiceId: 'I', amount: 10, currency: 'NGN' };
  const paid = replay(p, [
    { eventId: '1', type: 'charge.attempted', occurredAt: '2026-12-01T00:00:00Z' },
    { eventId: '2', type: 'charge.succeeded', occurredAt: '2026-12-01T00:00:01Z', amount: 10 },
  ]);
  const refunded = replay({ ...p, reference: 'B' }, [
    { eventId: '3', type: 'charge.attempted', occurredAt: '2026-12-01T00:00:00Z' },
    { eventId: '4', type: 'charge.succeeded', occurredAt: '2026-12-01T00:00:02Z', amount: 10 },
    { eventId: '5', type: 'refund.requested', occurredAt: '2026-12-01T00:01:00Z' },
    { eventId: '6', type: 'refund.succeeded', occurredAt: '2026-12-01T00:01:01Z' },
  ]);
  assert.deepEqual(findDoubleCharges([paid, refunded]), []);
});

test('extractReference finds the payment reference in ticket text', () => {
  assert.equal(extractReference('Customer says PAY-1002 charged twice'), 'PAY-1002');
  assert.equal(extractReference('no ref here'), null);
});

test('stored idempotency record holds no personal data', async () => {
  const store = memoryStore();
  await executeAction(createMockProvider(), store, { reference: 'PAY-1002', action: 'refund', amount: 15000, actor: 'Jane Doe' });
  const saved = await store.get(idempotencyKey({ reference: 'PAY-1002', action: 'refund', amount: 15000 }));
  assert.equal(saved.actor, undefined);
});
