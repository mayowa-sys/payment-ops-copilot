// Sends signed, Stripe-format webhook events to the app's web trigger, for testing the
// webhook path without a Stripe account. For real data, use scripts/stripe-seed.mjs.
//
//   WEBHOOK_URL=… WEBHOOK_SECRET=whsec_… node scripts/simulate-stripe.mjs [payments|refund|attacks]
import { signatureHeader } from '../src/stripe/signature.js';

const url = process.env.WEBHOOK_URL;
const secret = process.env.WEBHOOK_SECRET;
if (!url || !secret) {
  console.error('Set WEBHOOK_URL and WEBHOOK_SECRET.');
  process.exit(1);
}

const now = () => Math.floor(Date.now() / 1000);
const pi = (id, ref, invoice, extra = {}) => ({
  id, object: 'payment_intent', amount: 4900, amount_received: 4900, currency: 'usd', created: now(), livemode: false,
  latest_charge: `ch_${id.slice(3)}`, metadata: { reference: ref, invoice, customer_name: 'Test customer' }, ...extra,
});
const evt = (id, type, object, created = now()) => ({ id, object: 'event', type, created, livemode: false, data: { object } });

async function send(event, { sign = true, tamper = false } = {}) {
  const body = JSON.stringify(event);
  const headers = { 'Content-Type': 'application/json' };
  if (sign) headers['Stripe-Signature'] = signatureHeader(body, secret);
  const res = await fetch(url, { method: 'POST', headers, body: tamper ? body.replace('4900', '9900') : body });
  console.log(`${res.status} ${event.type} ${event.id}${sign ? '' : ' (unsigned)'}${tamper ? ' (tampered)' : ''}: ${await res.text()}`);
}

const scenario = process.argv[2] ?? 'payments';
const run = Date.now().toString(36);

if (scenario === 'payments') {
  // Double charge: two checkouts for INV-701, three seconds apart.
  await send(evt(`evt_${run}a`, 'payment_intent.succeeded', pi('pi_SimDouble0001', 'PAY-7101', 'INV-701'), now() - 3));
  await send(evt(`evt_${run}b`, 'payment_intent.succeeded', pi('pi_SimDouble0002', 'PAY-7102', 'INV-701')));
  // Stolen card.
  await send(evt(`evt_${run}c`, 'payment_intent.payment_failed', pi('pi_SimStolen0001', 'PAY-7301', 'INV-703', {
    amount_received: 0, last_payment_error: { code: 'card_declined', decline_code: 'stolen_card', charge: 'ch_SimStolen0001' },
  })));
  // The same delivery again (Stripe retries): stored once.
  await send(evt(`evt_${run}b`, 'payment_intent.succeeded', pi('pi_SimDouble0002', 'PAY-7102', 'INV-701')));
}

if (scenario === 'refund') {
  const refund = (status) => ({ id: 're_SimRefund0001', object: 'refund', amount: 4900, currency: 'usd', created: now() - 2, status, payment_intent: 'pi_SimDouble0002' });
  await send(evt(`evt_${run}r1`, 'refund.created', refund('pending')));
  await send(evt(`evt_${run}r2`, 'refund.updated', refund('succeeded')));
}

if (scenario === 'attacks') {
  const e = evt(`evt_${run}x`, 'payment_intent.succeeded', pi('pi_SimAttack0001', 'PAY-7999', 'INV-799'));
  await send(e, { sign: false });
  await send(e, { tamper: true });
  await send({ ...e, id: `evt_${run}live`, livemode: true });
}
