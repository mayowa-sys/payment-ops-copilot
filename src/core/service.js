// Glue: everything the Jira panel, the board, triage and the Rovo agent need for one payment.

import { replay } from './payment.js';
import { evaluate, assertAllowed } from './policy.js';
import { narrative } from './narrative.js';

// Demo references (PAY-1002) and Stripe PaymentIntent ids (pi_3Q...).
export const REF_PATTERN = /\b(PAY-\d{3,}|pi_[A-Za-z0-9]{10,})\b/i;

export function normalizeReference(ref) {
  const r = String(ref ?? '').trim();
  if (!r) return '';
  return /^pay-/i.test(r) ? r.toUpperCase() : r;
}

export function extractReference(text) {
  const m = String(text ?? '').match(REF_PATTERN);
  return m ? normalizeReference(m[1]) : null;
}

// The model sometimes passes a related reference (e.g. the other payment on the same invoice).
// When the agent runs on a ticket, the ticket's own reference wins unless the model's also appears on it.
export function resolveReference(modelRef, text) {
  const asked = normalizeReference(modelRef);
  const onTicket = extractReference(text);
  if (!onTicket) return asked;
  if (asked && String(text).toLowerCase().includes(asked.toLowerCase())) return asked;
  return onTicket;
}

const firstSuccessAt = (p) => p.history.find((h) => h.event === 'charge.succeeded')?.at ?? null;

export function buildContext(provider, reference, now = new Date()) {
  reference = normalizeReference(reference);
  const payment = provider.getPayment(reference);
  if (!payment) return { found: false, reference };
  const replayed = replay(payment, provider.getEvents(reference));
  const siblings = provider
    .paymentsForInvoice(payment.invoiceId)
    .map((p) => (p.reference === reference ? replayed : replay(p, provider.getEvents(p.reference))));
  const invoice = provider.getInvoice(payment.invoiceId);
  const evaluation = evaluate(replayed, { siblings, invoice, now });
  const ctx = {
    found: true,
    reference,
    source: payment.source ?? 'demo',
    stripeId: payment.stripeId ?? null,
    customer: payment.customer,
    payment: replayed,
    invoice,
    siblings: siblings.map((s) => ({
      reference: s.reference,
      state: s.state,
      captured: s.captured,
      refunded: s.refunded,
      firstSuccessAt: firstSuccessAt(s),
    })),
    ...evaluation,
  };
  ctx.summary = narrative(ctx);
  return ctx;
}

// Keyed on the provider's own payment id when there is one, so the key names the money
// that moves, not the label a merchant put on it.
export const idempotencyKey = ({ reference, stripeId, action, amount }) => `exec:v3:${stripeId || reference}:${action}:${amount ?? ''}`;

/**
 * Runs an action exactly once.
 *
 * The idempotency key is claimed atomically before anything happens (Forge KVS
 * FAIL_IF_EXISTS), so two simultaneous clicks cannot both get through. If the side
 * effect fails, the claim is released so the action can be tried again.
 *
 * @param {{claim:(k:string,v:any)=>Promise<any|null>, release:(k:string)=>Promise<void>}} store
 * @param {(record:object, ctx:object)=>Promise<object|void>} [perform] the side effect (provider call)
 */
export async function executeAction(provider, store, { reference, action, amount, actor }, now = new Date(), perform = async () => ({})) {
  reference = normalizeReference(reference);
  const ctx = buildContext(provider, reference, now);
  if (!ctx.found) throw new Error(`Unknown payment ${reference}`);
  const decision = assertAllowed(ctx, action, amount);
  const key = idempotencyKey({ reference, stripeId: ctx.stripeId, action, amount });
  const record = {
    key,
    reference,
    action,
    amount: amount ?? null,
    currency: ctx.payment.currency,
    at: now.toISOString(),
    reason: decision.reason,
  };
  // The actor's name goes into the Jira audit comment only; it is not kept in app storage.
  const existing = await store.claim(key, record);
  if (existing) return { ...existing, replayed: true };
  try {
    const outcome = (await perform(record, ctx)) ?? {};
    const done = { ...record, ...outcome };
    await store.update(key, done);
    return { ...done, actor: actor ?? 'unknown', replayed: false };
  } catch (e) {
    await store.release(key);
    throw e;
  }
}

/** In-memory store with the same claim semantics as Forge KVS FAIL_IF_EXISTS. */
export function memoryStore() {
  const m = new Map();
  return {
    get: async (k) => m.get(k),
    claim: async (k, v) => {
      if (m.has(k)) return m.get(k);
      m.set(k, v);
      return null;
    },
    update: async (k, v) => void m.set(k, v),
    release: async (k) => void m.delete(k),
  };
}
