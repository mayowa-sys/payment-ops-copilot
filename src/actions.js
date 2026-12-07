// Rovo agent actions. They read and explain; the only writes are internal comments.
// Money-moving actions stay behind the panel's buttons, which go through the guardrails.
import { resolveReference } from './core/service.js';
import { fmt } from './core/money.js';
import { contextFor, riskBoard } from './data.js';
import { replyRules } from './core/narrative.js';
import { readIssue, addInternalComment } from './jira.js';
import { recommendationComment } from './adf.js';

const ticketKey = (payload) => String(payload?.issueKey ?? payload?.context?.jira?.issueKey ?? '').trim();

async function ticketText(issueKey) {
  if (!issueKey) return '';
  try {
    return (await readIssue(issueKey)).text;
  } catch {
    return '';
  }
}

async function paymentFor(payload) {
  const issueKey = ticketKey(payload);
  const ref = resolveReference(payload?.paymentReference, await ticketText(issueKey));
  console.log(`agent action: ticket=${issueKey || 'none'} asked=${payload?.paymentReference ?? ''} used=${ref}`);
  const ctx = await contextFor(ref);
  if (!ctx.found) return { error: `No payment found for "${ref}". Ask the user for the payment reference (PAY-1234 or a Stripe pi_… id).` };
  const asked = String(payload?.paymentReference ?? '').trim();
  if (asked && asked.toLowerCase() !== ref.toLowerCase()) {
    ctx.note = `This ticket is about ${ref}, not ${asked}. All data here is for ${ref}. Refer to the payment as ${ref} in your answer.`;
  }
  return ctx;
}

const money = (ctx, n) => fmt(n, ctx.payment.currency);

export async function getTimeline(payload) {
  const ctx = await paymentFor(payload);
  if (ctx.error) return ctx;
  const { payment } = ctx;
  return {
    ...(ctx.note ? { note: ctx.note } : {}),
    ticketPaymentReference: payment.reference,
    dataSource: ctx.source === 'stripe' ? 'Stripe test mode (live webhooks)' : 'demo data',
    whatHappened: ctx.summary,
    customerReplyRules: replyRules(ctx),
    state: payment.state,
    amount: money(ctx, payment.amount),
    captured: money(ctx, payment.captured),
    refunded: money(ctx, payment.refunded),
    attempts: payment.attempts,
    lastDeclineCode: payment.lastDeclineCode,
    invoice: ctx.invoice,
    history: payment.history,
    duplicateWebhooksIgnored: payment.duplicateEvents.length,
    anomalies: payment.anomalies,
    otherPaymentsForInvoice: ctx.siblings.filter((s) => s.reference !== payment.reference),
    flags: ctx.flags,
  };
}

export async function getSafeActions(payload) {
  const ctx = await paymentFor(payload);
  if (ctx.error) return ctx;
  return {
    ...(ctx.note ? { note: ctx.note } : {}),
    ticketPaymentReference: ctx.reference,
    recommendation: ctx.recommendation,
    decisions: ctx.decisions,
    flags: ctx.flags,
    howToAct: 'A support agent clicks the action in the Payment Ops Copilot panel on the ticket. The panel checks the policy again and runs the action exactly once.',
  };
}

export async function logDecision(payload) {
  const ctx = await paymentFor(payload);
  if (ctx.error) return ctx;
  const issueKey = ticketKey(payload);
  if (!issueKey) return { logged: false, error: 'No issue key.' };
  const ok = await addInternalComment(issueKey, recommendationComment(ctx));
  return ok ? { logged: true, issueKey, visibility: 'internal note (not visible to the customer)' } : { logged: false };
}

export async function findPaymentRisks() {
  const board = await riskBoard('user');
  return {
    needsAction: board.needsAction,
    moneyAtStake: Object.entries(board.atStake).map(([c, n]) => fmt(n, c)),
    tickets: board.tickets.slice(0, 15).map((t) => ({
      issueKey: t.issueKey,
      summary: t.summary,
      paymentReference: t.reference,
      problem: t.issue,
      safeNextStep: t.recommendation,
      atStake: t.atStake ? fmt(t.atStake, t.currency) : null,
      why: t.why,
    })),
  };
}
