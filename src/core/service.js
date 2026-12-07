// Glue: everything the Jira panel and the Rovo agent need for one payment.

import { replay } from './payment.js';
import { evaluate, assertAllowed } from './policy.js';

export const REF_PATTERN = /\bPAY-\d{3,}\b/;

export function extractReference(text) {
  const m = (text ?? '').match(REF_PATTERN);
  return m ? m[0] : null;
}

// The model sometimes passes a related reference (e.g. the other payment on the same invoice).
// When the agent runs on a ticket, the ticket's own reference wins unless the model's also appears on it.
export function resolveReference(modelRef, text) {
  const asked = String(modelRef ?? '').trim().toUpperCase();
  const onTicket = extractReference(text);
  if (!onTicket) return asked;
  if (asked && text.includes(asked)) return asked;
  return onTicket;
}

export function buildContext(provider, reference, now = new Date()) {
  const payment = provider.getPayment(reference);
  if (!payment) return { found: false, reference };
  const replayed = replay(payment, provider.getEvents(reference));
  const siblings = provider
    .paymentsForInvoice(payment.invoiceId)
    .map((p) => (p.reference === reference ? replayed : replay(p, provider.getEvents(p.reference))));
  const invoice = provider.getInvoice(payment.invoiceId);
  const evaluation = evaluate(replayed, { siblings, invoice, now });
  return {
    found: true,
    reference,
    customer: payment.customer,
    payment: replayed,
    invoice,
    siblings: siblings.map((s) => ({ reference: s.reference, state: s.state, captured: s.captured, refunded: s.refunded })),
    ...evaluation,
  };
}

/**
 * Execute an action against the (mock) provider, exactly once.
 * @param {{get:(k:string)=>Promise<any>, set:(k:string,v:any)=>Promise<void>}} store idempotency store
 */
export async function executeAction(provider, store, { reference, action, amount, actor }, now = new Date()) {
  const ctx = buildContext(provider, reference, now);
  if (!ctx.found) throw new Error(`Unknown payment ${reference}`);
  const key = `exec:v2:${reference}:${action}:${amount ?? ''}`;
  const previous = await store.get(key);
  if (previous) return { ...previous, replayed: true };

  const decision = assertAllowed(ctx, action, amount);
  const record = {
    reference,
    action,
    amount: amount ?? null,
    at: now.toISOString(),
    reason: decision.reason,
    simulated: true, // the demo never moves real money
  };
  // The actor's name goes into the Jira audit comment only; it is not kept in app storage.
  await store.set(key, record);
  return { ...record, actor: actor ?? 'unknown', replayed: false };
}

export function memoryStore() {
  const m = new Map();
  return { get: async (k) => m.get(k), set: async (k, v) => void m.set(k, v) };
}
