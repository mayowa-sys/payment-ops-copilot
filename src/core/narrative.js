// Plain-English "what happened" for a payment, built from the replayed facts only.
import { STATES as S } from './payment.js';
import { fmt } from './money.js';

const when = (iso) => (iso ? iso.replace('T', ' ').replace(/\.\d+Z$|Z$/, ' UTC') : 'an unknown time');
const secondsBetween = (a, b) => Math.round(Math.abs(Date.parse(b) - Date.parse(a)) / 1000);
const successAt = (history) => history.find((h) => h.event === 'charge.succeeded')?.at ?? null;

export function narrative(ctx) {
  if (!ctx?.found) return null;
  const p = ctx.payment;
  const money = (n) => fmt(n, p.currency);
  const lines = [];
  const others = (ctx.siblings ?? []).filter((s) => s.reference !== p.reference && s.captured - s.refunded > 0);

  if (ctx.flags.includes('double_charge')) {
    const first = others[0];
    const gap = first?.firstSuccessAt && successAt(p.history) ? secondsBetween(first.firstSuccessAt, successAt(p.history)) : null;
    lines.push(
      `Charged twice for invoice ${p.invoiceId}: ${first?.reference ?? 'another payment'} and ${p.reference} each captured ${money(p.captured)}${gap !== null ? `, ${gap} second${gap === 1 ? '' : 's'} apart` : ''}. ${p.reference} is the duplicate.`,
    );
  } else if (others.length && p.captured - p.refunded > 0) {
    lines.push(`Invoice ${p.invoiceId} was also paid by ${others.map((o) => o.reference).join(', ')}. That later payment is the duplicate, not this one.`);
  }

  switch (p.state) {
    case S.FAILED_HARD:
      lines.push(`Declined as ${p.lastDeclineCode} after ${p.attempts} attempt${p.attempts === 1 ? '' : 's'} (last at ${when(p.lastAttemptAt)}). The issuer has flagged this card, so it must not be retried.`);
      break;
    case S.FAILED_SOFT:
      lines.push(`Declined as ${p.lastDeclineCode} after ${p.attempts} attempt${p.attempts === 1 ? '' : 's'} (last at ${when(p.lastAttemptAt)}). This kind of decline can succeed on a later retry.`);
      break;
    case S.DISPUTED: {
      const opened = p.history.find((h) => h.event === 'dispute.opened')?.at;
      lines.push(`Captured ${money(p.captured)}, then the customer opened a dispute on ${when(opened)}. The money is held until the dispute is decided.`);
      break;
    }
    case S.REFUND_PENDING:
      lines.push(`Captured ${money(p.captured)}; a refund has been requested and is waiting for the provider to confirm it.`);
      break;
    case S.REFUNDED:
    case S.PARTIALLY_REFUNDED:
      lines.push(`Captured ${money(p.captured)} and refunded ${money(p.refunded)}${p.state === S.REFUNDED ? ' in full' : ''}.`);
      break;
    case S.SUCCEEDED:
      if (!ctx.flags.includes('double_charge')) lines.push(`Captured ${money(p.captured)} in ${p.attempts} attempt${p.attempts === 1 ? '' : 's'}.`);
      break;
    default:
      lines.push(`Payment is ${p.state.replace(/_/g, ' ')}.`);
  }

  if (ctx.invoice && ctx.invoice.status !== 'paid' && p.captured - p.refunded > 0 && p.state !== S.DISPUTED) {
    lines.push(`The provider has the money, but the billing system still shows invoice ${ctx.invoice.id} as "${ctx.invoice.status}", so the customer may be chased or charged again.`);
  }
  if (p.duplicateEvents.length) {
    lines.push(`${p.duplicateEvents.length} duplicate webhook${p.duplicateEvents.length === 1 ? ' was' : 's were'} ignored.`);
  }
  if (p.anomalies.length) lines.push(`${p.anomalies.length} event${p.anomalies.length === 1 ? '' : 's'} arrived that the payment's state does not allow; a payments engineer should look.`);
  return lines.join(' ');
}

/** Short labels for the ticket, from most to least specific. */
export function triageLabels(ctx) {
  if (!ctx?.found) return [];
  const out = ['payment-ops'];
  const p = ctx.payment;
  if (ctx.flags.includes('double_charge')) out.push('double-charge');
  if (p.state === S.FAILED_HARD) out.push('hard-decline');
  if (p.state === S.FAILED_SOFT) out.push('soft-decline');
  if (p.state === S.DISPUTED) out.push('dispute');
  if (ctx.recommendation.action === 'mark_invoice_paid') out.push('invoice-out-of-sync');
  if (ctx.flags.includes('anomalies')) out.push('payment-anomaly');
  return out;
}

const SEVERITY = { double_charge: 0, dispute: 1, out_of_sync: 2, anomaly: 3, hard_decline: 4, soft_decline: 5, none: 9 };

export function severity(ctx) {
  if (!ctx?.found) return SEVERITY.none;
  const p = ctx.payment;
  if (ctx.flags.includes('double_charge') && ctx.recommendation.action === 'refund') return SEVERITY.double_charge;
  if (p.state === S.DISPUTED) return SEVERITY.dispute;
  if (ctx.recommendation.action === 'mark_invoice_paid') return SEVERITY.out_of_sync;
  if (ctx.flags.includes('anomalies')) return SEVERITY.anomaly;
  if (p.state === S.FAILED_HARD) return SEVERITY.hard_decline;
  if (p.state === S.FAILED_SOFT) return SEVERITY.soft_decline;
  return SEVERITY.none;
}

export const ISSUE_LABEL = {
  [SEVERITY.double_charge]: 'Double charge',
  [SEVERITY.dispute]: 'Open dispute',
  [SEVERITY.out_of_sync]: 'Invoice out of sync',
  [SEVERITY.anomaly]: 'Webhook anomaly',
  [SEVERITY.hard_decline]: 'Hard decline',
  [SEVERITY.soft_decline]: 'Soft decline',
  [SEVERITY.none]: 'No action needed',
};

/** Rows for the risk board, most urgent first, plus money at stake per currency. */
export function rankTickets(rows) {
  const ranked = rows
    .filter((r) => r.ctx?.found)
    .map((r) => {
      const sev = severity(r.ctx);
      const rec = r.ctx.recommendation;
      return {
        issueKey: r.issueKey,
        summary: r.summary,
        reference: r.ctx.reference,
        source: r.ctx.source,
        state: r.ctx.payment.state,
        issue: ISSUE_LABEL[sev],
        severity: sev,
        recommendation: rec.action,
        atStake: rec.action === 'refund' ? rec.amount : sev === SEVERITY.dispute ? r.ctx.payment.captured : 0,
        currency: r.ctx.payment.currency,
        why: rec.why,
      };
    })
    .sort((a, b) => a.severity - b.severity || a.issueKey.localeCompare(b.issueKey, undefined, { numeric: true }));
  // Several tickets can be about the same payment: count each payment's money once.
  const atStake = {};
  const counted = new Set();
  for (const r of ranked) {
    if (r.atStake > 0 && !counted.has(r.reference)) {
      counted.add(r.reference);
      atStake[r.currency] = (atStake[r.currency] ?? 0) + r.atStake;
    }
  }
  return { tickets: ranked, needsAction: ranked.filter((r) => r.severity < SEVERITY.none).length, atStake };
}

/**
 * What a customer reply may and may not say, from the facts. The agent writes the
 * words; these rules keep it from promising what hasn't happened.
 */
export function replyRules(ctx) {
  if (!ctx?.found) return null;
  const p = ctx.payment;
  const m = (n) => fmt(n, p.currency);
  const never = [
    'Do not mention decline codes, webhooks, internal policy, payment references other than the invoice, or other customers.',
  ];
  const rule = (mustSay, mustNotSay = []) => ({ mustSay, mustNotSay: [...mustNotSay, ...never] });

  if (p.state === S.REFUND_PENDING) {
    return rule([`A refund of ${m(p.refunded || ctx.recommendation.amount || p.captured)} has been requested and is being confirmed by the payment provider.`, 'Banks usually show refunds within 5–10 business days.'], ['Do not say the money is already back in their account.']);
  }
  if (p.state === S.REFUNDED || p.state === S.PARTIALLY_REFUNDED) {
    const at = p.history.filter((h) => h.event === 'refund.succeeded').at(-1)?.at;
    return rule([`A refund of ${m(p.refunded)} was issued${at ? ` on ${at.slice(0, 10)}` : ''}.`, 'Banks usually show refunds within 5–10 business days.']);
  }
  if (ctx.flags.includes('double_charge')) {
    return rule(
      [`Confirm they were charged twice for invoice ${p.invoiceId} and that the duplicate ${m(p.captured)} will be refunded.`, 'Say you will confirm once the refund is issued.'],
      ['No refund has been made yet: do not say it has been refunded, is being processed now, or give a date.'],
    );
  }
  if (p.state === S.DISPUTED) {
    return rule(['Explain that their bank has opened a dispute about this payment and the bank will decide the outcome.'], ['Do not offer or promise a refund while the dispute is open.']);
  }
  if (p.state === S.FAILED_HARD) {
    return rule(['Say the payment could not be completed with this card and ask them to use a different card or payment method.'], ['Do not say the card was reported stolen or lost, and do not say you will retry this card.']);
  }
  if (p.state === S.FAILED_SOFT) {
    return rule(['Say the payment was declined by their bank, suggest checking the balance or using another card, and say a retry will be attempted later.'], ['Do not give an exact retry time.']);
  }
  if (ctx.recommendation.action === 'mark_invoice_paid') {
    return rule([`Confirm the payment of ${m(p.captured)} was received and that invoice ${p.invoiceId} will be marked as paid.`, 'Say they will not be charged again for it.']);
  }
  return rule([`Confirm the payment of ${m(p.captured)} for invoice ${p.invoiceId} went through once and nothing more is needed.`]);
}
