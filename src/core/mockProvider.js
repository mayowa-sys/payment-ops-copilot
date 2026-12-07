// Synthetic payment provider + billing system for demos and tests.
// No real money and no real customer data. Each reference is a scenario a
// payments support team actually sees.

const t = (iso) => iso;

const PAYMENTS = {
  // 1. Customer charged twice for one invoice (two checkout attempts both succeeded).
  'PAY-1001': { reference: 'PAY-1001', invoiceId: 'INV-501', amount: 15000, currency: 'NGN', customer: 'Synthetic Customer A' },
  'PAY-1002': { reference: 'PAY-1002', invoiceId: 'INV-501', amount: 15000, currency: 'NGN', customer: 'Synthetic Customer A' },
  // 2. Soft decline, retry is allowed.
  'PAY-2001': { reference: 'PAY-2001', invoiceId: 'INV-502', amount: 8000, currency: 'NGN', customer: 'Synthetic Customer B' },
  // 3. Hard decline, must not retry.
  'PAY-3001': { reference: 'PAY-3001', invoiceId: 'INV-503', amount: 12000, currency: 'NGN', customer: 'Synthetic Customer C' },
  // 4. Under dispute, refund must be blocked.
  'PAY-4001': { reference: 'PAY-4001', invoiceId: 'INV-504', amount: 20000, currency: 'NGN', customer: 'Synthetic Customer D' },
  // 5. Provider says paid, billing system still says unpaid (webhook lost).
  'PAY-5001': { reference: 'PAY-5001', invoiceId: 'INV-505', amount: 5000, currency: 'NGN', customer: 'Synthetic Customer E' },
  // 6. Duplicated and out-of-order webhooks that still resolve to one clean success.
  'PAY-6001': { reference: 'PAY-6001', invoiceId: 'INV-506', amount: 9000, currency: 'NGN', customer: 'Synthetic Customer F' },
};

const EVENTS = {
  'PAY-1001': [
    { eventId: 'e1', type: 'charge.attempted', occurredAt: t('2026-12-01T09:00:00Z') },
    { eventId: 'e2', type: 'charge.succeeded', occurredAt: t('2026-12-01T09:00:05Z'), amount: 15000 },
  ],
  'PAY-1002': [
    { eventId: 'e3', type: 'charge.attempted', occurredAt: t('2026-12-01T09:00:02Z') },
    { eventId: 'e4', type: 'charge.succeeded', occurredAt: t('2026-12-01T09:00:07Z'), amount: 15000 },
  ],
  'PAY-2001': [
    { eventId: 'e5', type: 'charge.attempted', occurredAt: t('2026-12-01T08:00:00Z') },
    { eventId: 'e6', type: 'charge.failed', occurredAt: t('2026-12-01T08:00:03Z'), declineCode: 'insufficient_funds' },
  ],
  'PAY-3001': [
    { eventId: 'e7', type: 'charge.attempted', occurredAt: t('2026-12-01T10:00:00Z') },
    { eventId: 'e8', type: 'charge.failed', occurredAt: t('2026-12-01T10:00:02Z'), declineCode: 'stolen_card' },
  ],
  'PAY-4001': [
    { eventId: 'e9', type: 'charge.attempted', occurredAt: t('2026-11-20T10:00:00Z') },
    { eventId: 'e10', type: 'charge.succeeded', occurredAt: t('2026-11-20T10:00:04Z'), amount: 20000 },
    { eventId: 'e11', type: 'dispute.opened', occurredAt: t('2026-12-02T12:00:00Z') },
  ],
  'PAY-5001': [
    { eventId: 'e12', type: 'charge.attempted', occurredAt: t('2026-12-03T07:00:00Z') },
    { eventId: 'e13', type: 'charge.succeeded', occurredAt: t('2026-12-03T07:00:03Z'), amount: 5000 },
  ],
  'PAY-6001': [
    { eventId: 'e15', type: 'charge.succeeded', occurredAt: t('2026-12-03T11:00:04Z'), amount: 9000 },
    { eventId: 'e14', type: 'charge.attempted', occurredAt: t('2026-12-03T11:00:00Z') },
    { eventId: 'e15', type: 'charge.succeeded', occurredAt: t('2026-12-03T11:00:04Z'), amount: 9000 },
    { eventId: 'e15', type: 'charge.succeeded', occurredAt: t('2026-12-03T11:00:04Z'), amount: 9000 },
  ],
};

const INVOICES = {
  'INV-501': { id: 'INV-501', status: 'paid' },
  'INV-502': { id: 'INV-502', status: 'past_due' },
  'INV-503': { id: 'INV-503', status: 'past_due' },
  'INV-504': { id: 'INV-504', status: 'paid' },
  'INV-505': { id: 'INV-505', status: 'open' }, // out of sync on purpose
  'INV-506': { id: 'INV-506', status: 'paid' },
};

export function createMockProvider(overrides = {}) {
  const payments = { ...PAYMENTS, ...(overrides.payments ?? {}) };
  const events = { ...EVENTS, ...(overrides.events ?? {}) };
  const invoices = { ...INVOICES, ...(overrides.invoices ?? {}) };
  return {
    getPayment: (ref) => (payments[ref] ? { source: 'demo', ...payments[ref] } : null),
    getEvents: (ref) => [...(events[ref] ?? [])],
    getInvoice: (id) => invoices[id] ?? null,
    paymentsForInvoice: (invoiceId) => Object.values(payments).filter((p) => p.invoiceId === invoiceId).map((p) => ({ source: 'demo', ...p })),
    references: () => Object.keys(payments),
  };
}
