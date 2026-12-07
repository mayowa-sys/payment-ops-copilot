// The two calls that move (test-mode) money. Our idempotency key is sent as Stripe's
// Idempotency-Key, so the guarantee holds end to end: a retried request is answered
// by Stripe with the original result instead of a second refund.
import { api } from '../forge-interop.js';
import { toMinor } from '../core/money.js';

async function stripe(path, key, { method = 'GET', form, idempotencyKey } = {}) {
  const headers = { Authorization: `Bearer ${key}`, 'Stripe-Version': '2024-06-20' };
  if (form) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  const res = await api.fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers,
    body: form ? new URLSearchParams(form).toString() : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Stripe: ${json?.error?.message ?? res.status}`);
  if (json.livemode) throw new Error('Refusing a live-mode Stripe object.');
  return json;
}

export async function refundPayment(key, { stripeId, amount, currency, idempotencyKey, reason = 'requested_by_customer' }) {
  const r = await stripe('refunds', key, {
    method: 'POST',
    form: { payment_intent: stripeId, amount: String(toMinor(amount, currency)), reason },
    idempotencyKey,
  });
  return { stripeObject: r.id, stripeStatus: r.status };
}

export async function retryPayment(key, { stripeId, idempotencyKey }) {
  const pi = await stripe(`payment_intents/${stripeId}`, key);
  const pm = pi.last_payment_error?.payment_method?.id ?? pi.payment_method;
  if (!pm) throw new Error('Stripe: no payment method to retry with.');
  const after = await stripe(`payment_intents/${stripeId}/confirm`, key, { method: 'POST', form: { payment_method: pm }, idempotencyKey });
  return { stripeObject: after.id, stripeStatus: after.status };
}
