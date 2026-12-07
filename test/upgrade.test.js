import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockProvider } from '../src/core/mockProvider.js';
import { buildContext, executeAction, memoryStore, extractReference, resolveReference } from '../src/core/service.js';
import { verifyStripeSignature, signatureHeader } from '../src/stripe/signature.js';
import { normalizeStripeEvent, stripeOverrides } from '../src/stripe/normalize.js';
import { combinedOverrides, emptyEffects } from '../src/core/effects.js';
import { rankTickets, triageLabels } from '../src/core/narrative.js';
import { fmt, toMajor, toMinor } from '../src/core/money.js';

const NOW = new Date('2026-12-08T12:00:00Z');
const base = createMockProvider();

// ---------- exactly-once under concurrency ----------
test('two simultaneous clicks run the side effect once', async () => {
  const store = memoryStore();
  let calls = 0;
  const perform = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 10));
    return { simulated: true };
  };
  const args = { reference: 'PAY-1002', action: 'refund', amount: 15000 };
  const [a, b] = await Promise.all([executeAction(base, store, args, NOW, perform), executeAction(base, store, args, NOW, perform)]);
  assert.equal(calls, 1);
  assert.deepEqual([a.replayed, b.replayed].sort(), [false, true]);
});

test('a failed provider call releases the key so it can be retried', async () => {
  const store = memoryStore();
  const args = { reference: 'PAY-1002', action: 'refund', amount: 15000 };
  await assert.rejects(executeAction(base, store, args, NOW, async () => { throw new Error('Stripe 500'); }), /Stripe 500/);
  const retry = await executeAction(base, store, args, NOW, async () => ({ simulated: true }));
  assert.equal(retry.replayed, false);
});

// ---------- Stripe signatures ----------
const SECRET = 'whsec_test_secret';
const body = JSON.stringify({ id: 'evt_1', type: 'payment_intent.succeeded' });
const T = 1796700000;

test('a correctly signed webhook verifies', () => {
  assert.equal(verifyStripeSignature(body, signatureHeader(body, SECRET, T), SECRET, { nowSec: T + 5 }).ok, true);
});

test('a tampered body, wrong secret or stale timestamp is refused', () => {
  const h = signatureHeader(body, SECRET, T);
  assert.equal(verifyStripeSignature(body + ' ', h, SECRET, { nowSec: T }).ok, false);
  assert.equal(verifyStripeSignature(body, h, 'whsec_other', { nowSec: T }).ok, false);
  assert.match(verifyStripeSignature(body, h, SECRET, { nowSec: T + 301 }).reason, /replay window/);
  assert.match(verifyStripeSignature(body, 'garbage', SECRET, { nowSec: T }).reason, /malformed/);
  assert.match(verifyStripeSignature(body, h, '', { nowSec: T }).reason, /not configured/);
});

test('any matching v1 signature is accepted (secret rotation)', () => {
  const good = signatureHeader(body, SECRET, T).split(',')[1];
  assert.equal(verifyStripeSignature(body, `t=${T},v1=deadbeef,${good}`, SECRET, { nowSec: T }).ok, true);
});

// ---------- Stripe event mapping ----------
const pi = (id, extra = {}) => ({
  id, object: 'payment_intent', amount: 4900, amount_received: 4900, currency: 'usd', created: T - 100, livemode: false,
  metadata: { reference: '', invoice: 'INV-701', customer_name: 'Ada (test)' }, latest_charge: `ch_${id}`, ...extra,
});
const evt = (id, type, object, created) => ({ id, type, created, livemode: false, data: { object } });

function stripeProvider(events) {
  const payments = {};
  const byIntent = {};
  for (const e of events) {
    const n = normalizeStripeEvent(e);
    if (!n) continue;
    if (n.payment) payments[n.paymentIntentId] = n.payment;
    (byIntent[n.paymentIntentId] ??= []).push(...n.events);
  }
  return createMockProvider(combinedOverrides(base, stripeOverrides(Object.values(payments), byIntent), emptyEffects()));
}

test('two succeeded PaymentIntents for one invoice are a double charge, in USD', () => {
  const provider = stripeProvider([
    evt('evt_a', 'payment_intent.succeeded', pi('pi_A1234567890', { metadata: { reference: 'PAY-7101', invoice: 'INV-701' } }), T),
    evt('evt_b', 'payment_intent.succeeded', pi('pi_B1234567890', { metadata: { reference: 'PAY-7102', invoice: 'INV-701' } }), T + 3),
  ]);
  const ctx = buildContext(provider, 'PAY-7102', NOW);
  assert.equal(ctx.source, 'stripe');
  assert.equal(ctx.payment.captured, 49);
  assert.ok(ctx.flags.includes('double_charge'));
  assert.equal(ctx.recommendation.action, 'refund');
  assert.match(ctx.recommendation.why, /USD 49\.00/);
  assert.match(ctx.summary, /PAY-7101 and PAY-7102 each captured USD 49\.00, 3 seconds apart/);
});

test('a stolen-card decline from Stripe is a hard decline and retry is blocked', () => {
  const failed = pi('pi_C1234567890', {
    metadata: { reference: 'PAY-7301', invoice: 'INV-703' },
    last_payment_error: { code: 'card_declined', decline_code: 'stolen_card', charge: 'ch_C' },
  });
  const ctx = buildContext(stripeProvider([evt('evt_c', 'payment_intent.payment_failed', failed, T)]), 'PAY-7301', NOW);
  assert.equal(ctx.payment.state, 'failed_hard');
  assert.equal(ctx.decisions.find((d) => d.action === 'retry_charge').allowed, false);
  assert.deepEqual(triageLabels(ctx), ['payment-ops', 'hard-decline']);
});

test('refund.created then refund.updated count once; the extra report is a duplicate', () => {
  const p = pi('pi_D1234567890', { metadata: { reference: 'PAY-7401', invoice: 'INV-704' } });
  const refund = (status) => ({ id: 're_1', object: 'refund', amount: 4900, currency: 'usd', created: T + 10, status, payment_intent: p.id });
  const ctx = buildContext(
    stripeProvider([
      evt('evt_1', 'payment_intent.succeeded', p, T),
      evt('evt_2', 'refund.created', refund('pending'), T + 10),
      evt('evt_3', 'refund.updated', refund('succeeded'), T + 20),
    ]),
    'PAY-7401',
    NOW,
  );
  assert.equal(ctx.payment.state, 'refunded');
  assert.equal(ctx.payment.refunded, 49);
  assert.equal(ctx.payment.duplicateEvents.length, 1);
});

test('a dispute arriving before the payment webhook is still ordered correctly', () => {
  const p = pi('pi_E1234567890', { metadata: { reference: 'PAY-7501', invoice: 'INV-705' } });
  const dispute = { id: 'dp_1', object: 'dispute', payment_intent: p.id, created: T + 30, status: 'needs_response' };
  const ctx = buildContext(
    stripeProvider([evt('evt_d', 'charge.dispute.created', dispute, T + 30), evt('evt_p', 'payment_intent.succeeded', p, T)]),
    'PAY-7501',
    NOW,
  );
  assert.equal(ctx.payment.state, 'disputed');
  assert.equal(ctx.decisions.find((d) => d.action === 'refund').allowed, false);
});

test('billing status from checkout metadata drives the invoice-sync recommendation', () => {
  const p = pi('pi_F1234567890', { metadata: { reference: 'PAY-7601', invoice: 'INV-706', billing_status: 'open' } });
  const ctx = buildContext(stripeProvider([evt('evt_f', 'payment_intent.succeeded', p, T)]), 'PAY-7601', NOW);
  assert.equal(ctx.recommendation.action, 'mark_invoice_paid');
  assert.ok(triageLabels(ctx).includes('invoice-out-of-sync'));
});

test('unhandled Stripe events are ignored', () => {
  assert.equal(normalizeStripeEvent(evt('evt_x', 'customer.created', { id: 'cus_1' }, T)), null);
});

// ---------- references ----------
test('Stripe PaymentIntent ids are found on tickets and keep their case', () => {
  assert.equal(extractReference('Customer says pi_3QxYz12AbCdEf charged twice'), 'pi_3QxYz12AbCdEf');
  assert.equal(extractReference('payment pay-1002 failed'), 'PAY-1002');
  assert.equal(resolveReference('PAY-1001', 'Customer says pi_3QxYz12AbCdEf failed'), 'pi_3QxYz12AbCdEf');
});

// ---------- money ----------
test('money converts and formats per currency', () => {
  assert.equal(toMajor(4900, 'usd'), 49);
  assert.equal(toMinor(49, 'USD'), 4900);
  assert.equal(toMajor(500, 'JPY'), 500);
  assert.equal(fmt(15000, 'NGN'), 'NGN 15,000.00');
});

// ---------- narrative and board ----------
test('narrative explains the demo scenarios in plain English', () => {
  assert.match(buildContext(base, 'PAY-1002', NOW).summary, /Charged twice for invoice INV-501/);
  assert.match(buildContext(base, 'PAY-1001', NOW).summary, /also paid by PAY-1002/);
  assert.match(buildContext(base, 'PAY-3001', NOW).summary, /stolen_card.*must not be retried/);
  assert.match(buildContext(base, 'PAY-5001', NOW).summary, /billing system still shows invoice INV-505 as "open"/);
  assert.match(buildContext(base, 'PAY-6001', NOW).summary, /2 duplicate webhooks were ignored/);
});

test('the board ranks double charges first and totals money at stake', () => {
  const rows = ['PAY-6001', 'PAY-3001', 'PAY-1002', 'PAY-4001', 'PAY-5001'].map((ref, i) => ({
    issueKey: `T-${i + 1}`,
    summary: ref,
    ctx: buildContext(base, ref, NOW),
  }));
  const board = rankTickets(rows);
  assert.deepEqual(board.tickets.map((t) => t.reference), ['PAY-1002', 'PAY-4001', 'PAY-5001', 'PAY-3001', 'PAY-6001']);
  assert.equal(board.needsAction, 4);
  assert.deepEqual(board.atStake, { NGN: 35000 });
});

test('two tickets about the same payment count its money once', () => {
  const ctx = buildContext(base, 'PAY-4001', NOW);
  const board = rankTickets([{ issueKey: 'T-1', summary: 'a', ctx }, { issueKey: 'T-2', summary: 'b', ctx }]);
  assert.equal(board.tickets.length, 2);
  assert.deepEqual(board.atStake, { NGN: 20000 });
});

test('no customer name from Stripe metadata is kept', () => {
  const n = normalizeStripeEvent(evt('evt_p', 'payment_intent.succeeded', pi('pi_G1234567890', { metadata: { reference: 'PAY-7701', invoice: 'INV-707', customer_name: 'Ada Lovelace' } }), T));
  assert.equal(n.payment.customer, 'Stripe customer');
  assert.ok(!JSON.stringify(n).includes('Ada'));
});

test('a refund sent to Stripe blocks a second refund until the webhook arrives, then counts once', async () => {
  const { pendingRefundEffect } = await import('../src/core/effects.js');
  const p = pi('pi_H1234567890', { metadata: { reference: 'PAY-7801', invoice: 'INV-708' } });
  const paid = [evt('evt_h1', 'payment_intent.succeeded', p, T)];
  const record = { reference: 'PAY-7801', amount: 49, at: new Date((T + 5) * 1000).toISOString() };
  const effects = pendingRefundEffect(record, 're_H1');
  const build = (events) => {
    const payments = {};
    const byIntent = {};
    for (const e of events) {
      const n = normalizeStripeEvent(e);
      if (n.payment) payments[n.paymentIntentId] = n.payment;
      (byIntent[n.paymentIntentId] ??= []).push(...n.events);
    }
    return createMockProvider(combinedOverrides(base, stripeOverrides(Object.values(payments), byIntent), effects));
  };
  const pending = buildContext(build(paid), 'PAY-7801', NOW);
  assert.equal(pending.payment.state, 'refund_pending');
  assert.equal(pending.decisions.find((d) => d.action === 'refund').allowed, false);

  const refund = { id: 're_H1', object: 'refund', amount: 4900, currency: 'usd', created: T + 5, status: 'succeeded', payment_intent: p.id };
  const confirmed = buildContext(build([...paid, evt('evt_h2', 'refund.updated', refund, T + 8)]), 'PAY-7801', NOW);
  assert.equal(confirmed.payment.state, 'refunded');
  assert.equal(confirmed.payment.refunded, 49);
  assert.equal(confirmed.payment.duplicateEvents.length, 0);
});

test('reply rules never let the agent promise a refund that has not happened', async () => {
  const { replyRules } = await import('../src/core/narrative.js');
  const dbl = replyRules(buildContext(base, 'PAY-1002', NOW));
  assert.match(dbl.mustNotSay.join(' '), /No refund has been made yet/);
  assert.match(replyRules(buildContext(base, 'PAY-4001', NOW)).mustNotSay.join(' '), /Do not offer or promise a refund/);
  assert.match(replyRules(buildContext(base, 'PAY-3001', NOW)).mustNotSay.join(' '), /stolen/);
  assert.match(replyRules(buildContext(base, 'PAY-5001', NOW)).mustSay.join(' '), /will not be charged again/);
});
