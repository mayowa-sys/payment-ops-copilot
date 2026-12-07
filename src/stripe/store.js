// Stripe webhook data in Forge KVS.
//
// Each delivery's normalized events are stored under their own key, so concurrent
// webhooks never overwrite each other (no read-modify-write of a shared list).
import { kvs, WhereConditions } from '@forge/kvs';
import { normalizeStripeEvent, stripeOverrides } from './normalize.js';

const PAY = 'stripe:pay:';
const EVT = 'stripe:evt:';

async function all(prefix) {
  const out = [];
  let cursor;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    out.push(...page.results);
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

/** @returns {Promise<{ignored?:boolean, paymentIntentId?:string, reference?:string, events?:object[]}>} */
export async function ingestStripeEvent(evt) {
  const n = normalizeStripeEvent(evt);
  if (!n || !n.paymentIntentId) return { ignored: true, type: evt?.type };
  if (n.payment) await kvs.set(`${PAY}${n.paymentIntentId}`, n.payment);
  await Promise.all(n.events.map((e, i) => kvs.set(`${EVT}${n.paymentIntentId}:${evt.id}:${i}`, e)));
  const payment = n.payment ?? (await kvs.get(`${PAY}${n.paymentIntentId}`));
  return { paymentIntentId: n.paymentIntentId, reference: payment?.reference ?? n.paymentIntentId, events: n.events };
}

export async function loadStripeData() {
  const [pays, evts] = await Promise.all([all(PAY), all(EVT)]);
  const byIntent = {};
  for (const { key, value } of evts) {
    const intent = key.slice(EVT.length).split(':')[0];
    (byIntent[intent] ??= []).push(value);
  }
  return stripeOverrides(pays.map((p) => p.value), byIntent);
}
