// Payment lifecycle rebuilt from provider webhook events.
//
// Webhooks arrive duplicated, late and out of order. replay() dedupes them by
// eventId, orders them by occurredAt, and walks them through an explicit state
// machine. A transition the machine does not allow is never applied: it is
// recorded as an anomaly so the agent can explain it instead of trusting it.

export const STATES = Object.freeze({
  CREATED: 'created',
  PROCESSING: 'processing',
  SUCCEEDED: 'succeeded',
  FAILED_SOFT: 'failed_soft', // retryable decline
  FAILED_HARD: 'failed_hard', // never retry
  REFUND_PENDING: 'refund_pending',
  PARTIALLY_REFUNDED: 'partially_refunded',
  REFUNDED: 'refunded',
  DISPUTED: 'disputed',
  DISPUTE_WON: 'dispute_won',
  DISPUTE_LOST: 'dispute_lost',
});

const S = STATES;

// Allowed transitions: event type -> { fromState: toState }.
// refund.succeeded is resolved separately because the target depends on amounts.
const TRANSITIONS = {
  'charge.attempted': {
    [S.CREATED]: S.PROCESSING,
    [S.FAILED_SOFT]: S.PROCESSING,
  },
  'charge.succeeded': { [S.PROCESSING]: S.SUCCEEDED },
  'charge.failed': { [S.PROCESSING]: null }, // soft or hard, decided by decline code
  'refund.requested': {
    [S.SUCCEEDED]: S.REFUND_PENDING,
    [S.PARTIALLY_REFUNDED]: S.REFUND_PENDING,
  },
  'refund.succeeded': { [S.REFUND_PENDING]: null },
  'refund.failed': { [S.REFUND_PENDING]: null }, // back to where it was before the request
  'dispute.opened': {
    [S.SUCCEEDED]: S.DISPUTED,
    [S.PARTIALLY_REFUNDED]: S.DISPUTED,
  },
  'dispute.won': { [S.DISPUTED]: S.DISPUTE_WON },
  'dispute.lost': { [S.DISPUTED]: S.DISPUTE_LOST },
};

// Declines that must never be retried: retrying them is pointless at best and
// looks like card testing at worst.
export const HARD_DECLINES = new Set([
  'stolen_card',
  'lost_card',
  'fraudulent',
  'pickup_card',
  'invalid_account',
  'card_closed',
  'do_not_honor_permanent',
]);

export function isHardDecline(code) {
  return HARD_DECLINES.has(code);
}

/**
 * @param {Array<{eventId:string,type:string,occurredAt:string,amount?:number,declineCode?:string}>} events
 * @param {{reference:string, invoiceId:string, amount:number, currency:string}} payment
 */
export function replay(payment, events) {
  const seen = new Set();
  const duplicates = [];
  const unique = [];
  for (const e of events) {
    if (seen.has(e.eventId)) {
      duplicates.push(e.eventId);
      continue;
    }
    seen.add(e.eventId);
    unique.push(e);
  }
  // Stable sort by time; ties keep arrival order.
  const ordered = unique
    .map((e, i) => ({ e, i }))
    .sort((a, b) => Date.parse(a.e.occurredAt) - Date.parse(b.e.occurredAt) || a.i - b.i)
    .map(({ e }) => e);

  const result = {
    reference: payment.reference,
    invoiceId: payment.invoiceId,
    currency: payment.currency,
    amount: payment.amount,
    state: S.CREATED,
    captured: 0,
    refunded: 0,
    attempts: 0,
    lastDeclineCode: null,
    lastAttemptAt: null,
    history: [],
    anomalies: [],
    duplicateEvents: duplicates,
  };

  let stateBeforeRefund = null;
  let pendingRefund = 0;

  for (const e of ordered) {
    const from = result.state;
    const table = TRANSITIONS[e.type];
    if (!table || !(from in table)) {
      result.anomalies.push({
        kind: 'invalid_transition',
        eventId: e.eventId,
        detail: `${e.type} is not valid in state ${from}; ignored`,
      });
      continue;
    }

    let to = table[from];
    switch (e.type) {
      case 'charge.attempted':
        result.attempts += 1;
        result.lastAttemptAt = e.occurredAt;
        break;
      case 'charge.succeeded':
        result.captured += e.amount ?? payment.amount;
        break;
      case 'charge.failed':
        result.lastDeclineCode = e.declineCode ?? 'unknown';
        to = isHardDecline(result.lastDeclineCode) ? S.FAILED_HARD : S.FAILED_SOFT;
        break;
      case 'refund.requested':
        stateBeforeRefund = from;
        pendingRefund = e.amount ?? result.captured - result.refunded;
        break;
      case 'refund.succeeded': {
        const amt = e.amount ?? pendingRefund;
        result.refunded += amt;
        pendingRefund = 0;
        to = result.refunded >= result.captured ? S.REFUNDED : S.PARTIALLY_REFUNDED;
        break;
      }
      case 'refund.failed':
        pendingRefund = 0;
        to = stateBeforeRefund ?? S.SUCCEEDED;
        break;
      default:
        break;
    }

    result.history.push({ at: e.occurredAt, event: e.type, from, to, eventId: e.eventId });
    result.state = to;
  }

  if (result.refunded > result.captured) {
    result.anomalies.push({
      kind: 'over_refund',
      detail: `refunded ${result.refunded} exceeds captured ${result.captured}`,
    });
  }
  return result;
}

export function netCaptured(p) {
  return p.captured - p.refunded;
}
