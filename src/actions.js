// Rovo agent actions. They read and explain; the only write is an audit comment.
// Money-moving actions stay behind the panel's buttons, which go through the guardrails.
import { api, route } from './forge-interop.js';
import { createMockProvider } from './core/mockProvider.js';
import { buildContext, resolveReference } from './core/service.js';
import { recommendationComment } from './adf.js';
import { kvs } from '@forge/kvs';
import { EFFECTS_KEY, emptyEffects, providerOverrides } from './core/effects.js';

const baseProvider = createMockProvider();

function ticketKey(payload) {
  return String(payload?.issueKey ?? payload?.context?.jira?.issueKey ?? '').trim();
}

async function ticketText(issueKey) {
  if (!issueKey) return '';
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description`);
  if (!res.ok) return '';
  const issue = await res.json();
  return `${issue.fields.summary ?? ''} ${JSON.stringify(issue.fields.description ?? '')}`.toUpperCase();
}

async function contextFor(payload) {
  const issueKey = ticketKey(payload);
  const ref = resolveReference(payload?.paymentReference, await ticketText(issueKey));
  console.log(`agent action: ticket=${issueKey || 'none'} asked=${payload?.paymentReference ?? ''} used=${ref}`);
  const effects = (await kvs.get(EFFECTS_KEY)) ?? emptyEffects();
  const ctx = buildContext(createMockProvider(providerOverrides(baseProvider, effects)), ref);
  if (!ctx.found) return { error: `No payment found for "${ref}". Ask the user for the PAY-xxxx reference.` };
  const asked = String(payload?.paymentReference ?? '').trim().toUpperCase();
  if (asked && asked !== ref) {
    ctx.note = `This ticket is about ${ref}, not ${asked}. All data here is for ${ref}. Refer to the payment as ${ref} in your answer.`;
  }
  return ctx;
}

export async function getTimeline(payload) {
  const ctx = await contextFor(payload);
  if (ctx.error) return ctx;
  const { payment, siblings, flags, invoice } = ctx;
  return {
    ...(ctx.note ? { note: ctx.note } : {}),
    ticketPaymentReference: payment.reference,
    invoice,
    state: payment.state,
    amount: payment.amount,
    currency: payment.currency,
    captured: payment.captured,
    refunded: payment.refunded,
    attempts: payment.attempts,
    lastDeclineCode: payment.lastDeclineCode,
    history: payment.history,
    duplicateWebhooksIgnored: payment.duplicateEvents.length,
    anomalies: payment.anomalies,
    otherPaymentsForInvoice: siblings.filter((s) => s.reference !== payment.reference),
    flags,
  };
}

export async function getSafeActions(payload) {
  const ctx = await contextFor(payload);
  if (ctx.error) return ctx;
  return { ...(ctx.note ? { note: ctx.note } : {}), ticketPaymentReference: ctx.reference, recommendation: ctx.recommendation, decisions: ctx.decisions, flags: ctx.flags };
}

export async function logDecision(payload) {
  const ctx = await contextFor(payload);
  if (ctx.error) return ctx;
  const issueKey = ticketKey(payload);
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: recommendationComment(ctx) }),
    });
  return res.ok
    ? { logged: true, issueKey, recommendation: ctx.recommendation }
    : { logged: false, status: res.status };
}
