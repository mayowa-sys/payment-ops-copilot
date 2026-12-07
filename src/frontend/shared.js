export const ACTION_LABELS = {
  retry_charge: 'Retry charge',
  refund: 'Refund',
  mark_invoice_paid: 'Mark invoice paid',
  escalate: 'Escalate',
  none: 'Nothing to do',
  wait: 'Wait',
};

export const EVENT_LABELS = {
  'charge.attempted': 'Charge attempted',
  'charge.succeeded': 'Charge succeeded',
  'charge.failed': 'Charge declined',
  'refund.requested': 'Refund requested',
  'refund.succeeded': 'Refund succeeded',
  'refund.failed': 'Refund failed',
  'dispute.opened': 'Dispute opened',
  'dispute.won': 'Dispute won',
  'dispute.lost': 'Dispute lost',
};

export const pretty = (s) => String(s ?? '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export const stateAppearance = (s) =>
  ({
    succeeded: 'success',
    refunded: 'inprogress',
    partially_refunded: 'inprogress',
    refund_pending: 'inprogress',
    failed_hard: 'removed',
    failed_soft: 'moved',
    disputed: 'removed',
    dispute_won: 'success',
    dispute_lost: 'removed',
  })[s] ?? 'default';

const ZERO_DECIMAL = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);
export function fmt(amount, currency) {
  const c = String(currency ?? '').toUpperCase();
  const d = ZERO_DECIMAL.has(c) ? 0 : 2;
  return `${c} ${Number(amount ?? 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`.trim();
}

export const when = (iso) => String(iso ?? '').replace('T', ' ').replace(/\.\d+Z$|Z$/, '');
