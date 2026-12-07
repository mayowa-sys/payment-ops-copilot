// Maps Stripe webhook events onto the core's provider-neutral event model.
//
// Event ids are derived from Stripe object ids (charge, refund, dispute), not from
// the webhook delivery. So when Stripe tells us the same fact twice (refund.created
// and refund.updated both say "a refund was requested"), replay() sees one event and
// counts the other as a duplicate.
import { toMajor } from '../core/money.js';

const iso = (sec) => (Number.isFinite(Number(sec)) && sec != null ? new Date(Number(sec) * 1000) : new Date()).toISOString();
const idOf = (x) => (typeof x === 'string' ? x : x?.id ?? null);

export const HANDLED_EVENTS = [
  'payment_intent.created',
  'payment_intent.succeeded',
  'payment_intent.payment_failed',
  'refund.created',
  'refund.updated',
  'refund.failed',
  'charge.refunded',
  'charge.dispute.created',
  'charge.dispute.closed',
];

export function paymentFromIntent(pi) {
  const md = pi.metadata ?? {};
  const currency = String(pi.currency ?? '').toUpperCase();
  return {
    source: 'stripe',
    stripeId: pi.id,
    created: Number(pi.created) || 0,
    reference: (md.reference || pi.id).trim(),
    invoiceId: md.invoice || idOf(pi.invoice) || pi.id,
    amount: toMajor(pi.amount, currency),
    currency,
    // No customer name or id is kept: the app doesn't need personal data to do its job.
    customer: 'Stripe customer',
    // The merchant's own billing system status, when the checkout passes it along.
    billingStatus: md.billing_status || null,
  };
}

function refundEvents(r, at) {
  const currency = r.currency;
  const amount = toMajor(r.amount, currency);
  const out = [{ eventId: `${r.id}:requested`, type: 'refund.requested', occurredAt: iso(r.created), amount }];
  if (r.status === 'succeeded') out.push({ eventId: `${r.id}:succeeded`, type: 'refund.succeeded', occurredAt: at, amount });
  if (r.status === 'failed' || r.status === 'canceled') out.push({ eventId: `${r.id}:failed`, type: 'refund.failed', occurredAt: at });
  return out;
}

/**
 * @returns {null | {paymentIntentId:string, payment?:object, events:object[]}}
 */
export function normalizeStripeEvent(evt) {
  const o = evt?.data?.object ?? {};
  const at = iso(evt.created);
  const before = iso(Number(evt.created) - 1);
  switch (evt?.type) {
    case 'payment_intent.created':
      return { paymentIntentId: o.id, payment: paymentFromIntent(o), events: [] };
    case 'payment_intent.succeeded': {
      const ch = idOf(o.latest_charge) ?? `${o.id}:charge`;
      return {
        paymentIntentId: o.id,
        payment: paymentFromIntent(o),
        events: [
          { eventId: `${ch}:attempt`, type: 'charge.attempted', occurredAt: before },
          { eventId: `${ch}:succeeded`, type: 'charge.succeeded', occurredAt: at, amount: toMajor(o.amount_received ?? o.amount, o.currency) },
        ],
      };
    }
    case 'payment_intent.payment_failed': {
      const err = o.last_payment_error ?? {};
      const ch = idOf(err.charge) ?? evt.id;
      return {
        paymentIntentId: o.id,
        payment: paymentFromIntent(o),
        events: [
          { eventId: `${ch}:attempt`, type: 'charge.attempted', occurredAt: before },
          { eventId: `${ch}:failed`, type: 'charge.failed', occurredAt: at, declineCode: err.decline_code || err.code || 'unknown' },
        ],
      };
    }
    case 'refund.created':
    case 'refund.updated':
    case 'refund.failed':
      if (!o.payment_intent) return null;
      return { paymentIntentId: idOf(o.payment_intent), events: refundEvents(o, at) };
    case 'charge.refunded': {
      const refunds = o.refunds?.data ?? [];
      if (!o.payment_intent || refunds.length === 0) return null;
      return { paymentIntentId: idOf(o.payment_intent), events: refunds.flatMap((r) => refundEvents({ currency: o.currency, ...r }, at)) };
    }
    case 'charge.dispute.created':
    case 'charge.dispute.closed': {
      if (!o.payment_intent) return null;
      const events = [{ eventId: `${o.id}:opened`, type: 'dispute.opened', occurredAt: iso(o.created) }];
      if (evt.type === 'charge.dispute.closed' && (o.status === 'won' || o.status === 'lost')) {
        events.push({ eventId: `${o.id}:${o.status}`, type: `dispute.${o.status}`, occurredAt: at });
      }
      return { paymentIntentId: idOf(o.payment_intent), events };
    }
    default:
      return null;
  }
}

// Stripe timestamps are whole seconds, and test cards like pm_card_createDispute open the
// dispute in the same second as the capture, so the dispute can be stamped a second
// *before* the payment_intent.succeeded event. A dispute or refund can only follow a
// capture, so one stamped at most CLOCK_SKEW_MS before the first capture is moved to just
// after it. Anything further off is left alone and the replay reports it as an anomaly.
const CLOCK_SKEW_MS = 2000;
const AFTER_CAPTURE = /^(dispute|refund)\./;

export function alignToCapture(events) {
  const capture = events.filter((e) => e.type === 'charge.succeeded').map((e) => Date.parse(e.occurredAt)).sort((a, b) => a - b)[0];
  if (capture === undefined) return events;
  return events.map((e) => {
    const t = Date.parse(e.occurredAt);
    if (!AFTER_CAPTURE.test(e.type) || t > capture || capture - t > CLOCK_SKEW_MS) return e;
    return { ...e, occurredAt: new Date(capture + 1).toISOString() };
  });
}

/**
 * Builds createMockProvider-style overrides from stored Stripe records.
 * @param {object[]} payments  stored paymentFromIntent() records
 * @param {Record<string, object[]>} eventsByIntent  stored events per PaymentIntent id
 */
export function stripeOverrides(payments, eventsByIntent) {
  const out = { payments: {}, events: {}, invoices: {} };
  // If two PaymentIntents carry the same merchant reference, the newest one is that
  // payment; older ones are superseded (a re-issued checkout, or a re-seeded test).
  const latest = {};
  for (const p of payments) {
    const k = p.reference.toLowerCase();
    if (!latest[k] || (p.created ?? 0) >= (latest[k].created ?? 0)) latest[k] = p;
  }
  payments = Object.values(latest);
  for (const p of payments) {
    out.payments[p.reference] = p;
    out.events[p.reference] = alignToCapture(eventsByIntent[p.stripeId] ?? []);
  }
  // The billing system's view of each invoice: what checkout told us, else derived.
  const byInvoice = {};
  for (const p of payments) (byInvoice[p.invoiceId] ??= []).push(p);
  for (const [id, ps] of Object.entries(byInvoice)) {
    const declared = ps.map((p) => p.billingStatus).find(Boolean);
    const anyCaptured = ps.some((p) => out.events[p.reference].some((e) => e.type === 'charge.succeeded'));
    out.invoices[id] = { id, status: declared ?? (anyCaptured ? 'paid' : 'open') };
  }
  return out;
}
