// Atlassian Document Format for the app's internal comments.
import { fmt } from './core/money.js';

const text = (t, marks) => ({ type: 'text', text: t, ...(marks ? { marks } : {}) });
const strong = (t) => text(t, [{ type: 'strong' }]);
const para = (...parts) => ({ type: 'paragraph', content: parts.map((p) => (typeof p === 'string' ? text(p) : p)) });
const panel = (panelType, ...content) => ({ type: 'panel', attrs: { panelType }, content });
const doc = (...content) => ({ type: 'doc', version: 1, content });

const ACTION = { refund: 'Refund', retry_charge: 'Retry charge', mark_invoice_paid: 'Mark invoice paid', escalate: 'Escalate', none: 'No action', wait: 'Wait' };
const action = (a) => ACTION[a] ?? a;
const recLine = (r, currency) => `${action(r.action)}${r.amount ? ` ${fmt(r.amount, currency)}` : ''}`;

export function auditComment(record) {
  const how = record.stripeObject
    ? `Sent to Stripe (test mode) as ${record.stripeObject}, status ${record.stripeStatus}. Stripe's webhook will confirm the result on this ticket.`
    : record.action === 'escalate'
      ? 'Escalated to a payments engineer.'
      : 'Applied to the demo provider (no real money moved).';
  return doc(
    panel(
      'success',
      para(strong(`${action(record.action)}${record.amount ? ` ${fmt(record.amount, record.currency)}` : ''} on ${record.reference}`)),
      para(`Policy: ${record.reason}`),
      para(how),
      para(`By ${record.actor} at ${record.at}. Exactly-once key: ${record.key}`),
    ),
  );
}

export function triageComment(ctx) {
  const r = ctx.recommendation;
  const blocked = ctx.decisions.filter((d) => !d.allowed && d.action !== 'escalate');
  return doc(
    panel(
      r.action === 'none' ? 'info' : 'note',
      para(strong(`Payment Ops Copilot triage: ${ctx.reference}`), ` (${ctx.source === 'stripe' ? 'Stripe test mode' : 'demo data'})`),
      para(strong('What happened: '), ctx.summary ?? ''),
      para(strong('Safe next step: '), `${recLine(r, ctx.payment.currency)}. ${r.why}`),
      ...(blocked.length ? [para(strong('Blocked by policy: '), blocked.map((d) => `${action(d.action)} (${d.reason})`).join(' '))] : []),
      para('Open the Payment Ops Copilot panel on this ticket to act. Every action is checked against policy again and runs exactly once.'),
    ),
  );
}

export function recommendationComment(ctx) {
  const r = ctx.recommendation;
  return doc(
    panel(
      'info',
      para(strong(`Summary from the Payment Ops Copilot agent: ${ctx.reference}`)),
      para(strong('What happened: '), ctx.summary ?? ''),
      para(strong('Policy: '), `${recLine(r, ctx.payment.currency)}. ${r.why}`),
    ),
  );
}

const STRIPE_EVENT_TEXT = {
  'refund.succeeded': 'Stripe confirmed the refund',
  'refund.failed': 'Stripe reported that the refund failed',
  'dispute.opened': 'Stripe reported a new dispute',
  'dispute.won': 'Stripe reported the dispute was won',
  'dispute.lost': 'Stripe reported the dispute was lost',
  'charge.succeeded': 'Stripe reported a successful charge',
  'charge.failed': 'Stripe reported a declined charge',
};
export const NOTIFY_EVENTS = Object.keys(STRIPE_EVENT_TEXT);

export function stripeUpdateComment(ctx, eventTypes) {
  const what = eventTypes.map((t) => STRIPE_EVENT_TEXT[t]).filter(Boolean).join('; ');
  return doc(
    panel(
      'info',
      para(strong(`Stripe webhook: ${what} for ${ctx.reference}.`)),
      para(`Payment is now ${ctx.payment.state.replace(/_/g, ' ')}. ${ctx.summary ?? ''}`),
      para(strong('Safe next step: '), `${recLine(ctx.recommendation, ctx.payment.currency)}. ${ctx.recommendation.why}`),
    ),
  );
}
