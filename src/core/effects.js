// Simulated provider effects for the demo.
//
// The mock provider is read-only, so when a human runs an action from the panel we
// record what a real provider would send back (webhook events, invoice status) and
// layer it on top of the base data. The panel and the agent then see the new state.

export const EFFECTS_KEY = 'effects:v1';

export function emptyEffects() {
  return { events: {}, invoices: {} };
}

/** Effects a successful action produces. */
export function effectsFor(record, ctx) {
  const at = record.at;
  const ref = record.reference;
  const tag = `${ref}:${record.action}:${record.amount ?? ''}`;
  switch (record.action) {
    case 'refund':
      return {
        events: {
          [ref]: [
            { eventId: `sim-${tag}-req`, type: 'refund.requested', occurredAt: at, amount: record.amount },
            { eventId: `sim-${tag}-ok`, type: 'refund.succeeded', occurredAt: at, amount: record.amount },
          ],
        },
        invoices: {},
      };
    case 'mark_invoice_paid':
      return { events: {}, invoices: ctx?.invoice ? { [ctx.invoice.id]: { ...ctx.invoice, status: 'paid' } } : {} };
    default:
      return emptyEffects();
  }
}

export function mergeEffects(base, add) {
  const out = { events: { ...base.events }, invoices: { ...base.invoices, ...add.invoices } };
  for (const [ref, evs] of Object.entries(add.events)) {
    const existing = out.events[ref] ?? [];
    const ids = new Set(existing.map((e) => e.eventId));
    out.events[ref] = [...existing, ...evs.filter((e) => !ids.has(e.eventId))];
  }
  return out;
}

/** Overrides for createMockProvider: base events plus simulated ones. */
export function providerOverrides(baseProvider, effects) {
  const events = {};
  for (const [ref, evs] of Object.entries(effects.events)) events[ref] = [...baseProvider.getEvents(ref), ...evs];
  return { events, invoices: effects.invoices };
}

/**
 * Everything the provider should see: demo scenarios, stored Stripe data, and the
 * effects of actions taken from the panel, merged by payment reference.
 */
export function combinedOverrides(baseProvider, stripe, effects) {
  const events = { ...stripe.events };
  for (const [ref, evs] of Object.entries(effects.events)) {
    const known = events[ref] ?? baseProvider.getEvents(ref);
    // Once the provider's webhook reports the same fact, the local placeholder steps aside.
    const ids = new Set(known.map((e) => e.eventId));
    events[ref] = [...known, ...evs.filter((e) => !ids.has(e.eventId))];
  }
  return {
    payments: stripe.payments,
    events,
    invoices: { ...stripe.invoices, ...effects.invoices },
  };
}

/**
 * After a refund is sent to Stripe, the payment is "refund pending" until Stripe's
 * webhook confirms it, so the panel can't offer a second refund in the meantime.
 * The event id matches the one the webhook produces (`${refundId}:requested`).
 */
export function pendingRefundEffect(record, refundId) {
  return {
    events: { [record.reference]: [{ eventId: `${refundId}:requested`, type: 'refund.requested', occurredAt: record.at, amount: record.amount }] },
    invoices: {},
  };
}
