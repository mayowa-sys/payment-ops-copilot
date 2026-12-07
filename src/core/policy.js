// Guardrails: which support actions are safe for a payment right now, and why.
//
// The Rovo agent may *suggest* anything, but only actions this module allows
// can be executed. Every decision carries a plain-English reason so a support
// agent (or a judge) can see why something was blocked.

import { STATES as S, netCaptured, isHardDecline } from './payment.js';
import { fmt } from './money.js';

export const MAX_ATTEMPTS = 4;
// Minimum wait between charge attempts, by attempt number (1-based), in hours.
export const BACKOFF_HOURS = [0, 24, 72, 120];

const allow = (action, reason, extra = {}) => ({ action, allowed: true, reason, ...extra });
const block = (action, reason) => ({ action, allowed: false, reason });

/**
 * Payments that captured money for the same invoice. More than one is a double charge.
 * @param {ReturnType<import('./payment.js').replay>[]} siblings all payments for the invoice
 */
export function findDoubleCharges(siblings) {
  const paid = siblings.filter((p) => netCaptured(p) > 0);
  if (paid.length <= 1) return [];
  // Keep the earliest successful payment; every later one is the duplicate.
  const byFirstSuccess = [...paid].sort((a, b) => firstSuccessAt(a) - firstSuccessAt(b));
  return byFirstSuccess.slice(1).map((p) => p.reference);
}

function firstSuccessAt(p) {
  const h = p.history.find((x) => x.event === 'charge.succeeded');
  return h ? Date.parse(h.at) : Infinity;
}

/**
 * @param {object} payment  result of replay()
 * @param {object} ctx
 * @param {object[]} ctx.siblings   all replayed payments for the same invoice (including this one)
 * @param {{status:string}|null} ctx.invoice  the billing system's view of the invoice
 * @param {Date} ctx.now
 */
export function evaluate(payment, { siblings = [payment], invoice = null, now = new Date() } = {}) {
  const decisions = [];
  const duplicates = findDoubleCharges(siblings);
  const invoiceAlreadyPaid = siblings.some((p) => p.reference !== payment.reference && netCaptured(p) > 0);
  const remaining = netCaptured(payment);

  // --- retry ---
  if (payment.state === S.FAILED_HARD) {
    decisions.push(block('retry_charge', `Hard decline (${payment.lastDeclineCode}). Retrying a hard decline is never safe.`));
  } else if (payment.state !== S.FAILED_SOFT) {
    decisions.push(block('retry_charge', `Only a soft-declined payment can be retried; this one is ${payment.state}.`));
  } else if (invoiceAlreadyPaid) {
    decisions.push(block('retry_charge', `Invoice ${payment.invoiceId} is already paid by another payment. Retrying would double-charge.`));
  } else if (payment.attempts >= MAX_ATTEMPTS) {
    decisions.push(block('retry_charge', `Already attempted ${payment.attempts} times (limit ${MAX_ATTEMPTS}).`));
  } else {
    const waitH = BACKOFF_HOURS[Math.min(payment.attempts, BACKOFF_HOURS.length - 1)];
    const earliest = Date.parse(payment.lastAttemptAt ?? 0) + waitH * 3600_000;
    if (now.getTime() < earliest) {
      decisions.push(block('retry_charge', `Too soon: next retry allowed after ${new Date(earliest).toISOString()} (${waitH}h backoff).`));
    } else {
      decisions.push(allow('retry_charge', `Soft decline (${payment.lastDeclineCode}), attempt ${payment.attempts + 1} of ${MAX_ATTEMPTS}.`));
    }
  }

  // --- refund ---
  if (payment.state === S.DISPUTED) {
    decisions.push(block('refund', 'Payment is under dispute. Refunding now can pay the customer twice; respond to the dispute instead.'));
  } else if (payment.state === S.REFUND_PENDING) {
    decisions.push(block('refund', 'A refund is already in flight. Wait for it to settle.'));
  } else if (remaining <= 0) {
    decisions.push(block('refund', 'Nothing left to refund.'));
  } else if (duplicates.includes(payment.reference)) {
    decisions.push(allow('refund', `Duplicate charge for invoice ${payment.invoiceId}. Refund the full ${fmt(remaining, payment.currency)}.`, { maxAmount: remaining, recommendedAmount: remaining }));
  } else {
    decisions.push(allow('refund', `Up to ${fmt(remaining, payment.currency)} can be refunded. Needs a customer-facing reason.`, { maxAmount: remaining }));
  }

  // --- invoice sync ---
  if (invoice && remaining > 0 && payment.state !== S.DISPUTED && invoice.status !== 'paid') {
    decisions.push(allow('mark_invoice_paid', `Provider captured ${fmt(payment.captured, payment.currency)} but the billing system shows invoice ${payment.invoiceId} as "${invoice.status}". Sync it; do not charge again.`));
  } else {
    decisions.push(block('mark_invoice_paid', invoice ? `Invoice is ${invoice.status}; nothing to sync.` : 'No invoice record found.'));
  }

  // --- escalate is always possible ---
  decisions.push(allow('escalate', 'Hand off to a payments engineer with the timeline attached.'));

  return {
    decisions,
    recommendation: recommend(payment, decisions, duplicates),
    flags: flags(payment, duplicates),
  };
}

function flags(payment, duplicates) {
  const out = [];
  if (duplicates.includes(payment.reference)) out.push('double_charge');
  if (payment.duplicateEvents.length) out.push('duplicate_webhooks');
  if (payment.anomalies.length) out.push('anomalies');
  return out;
}

function recommend(payment, decisions, duplicates) {
  const ok = (a) => decisions.find((d) => d.action === a && d.allowed);
  if (payment.anomalies.some((a) => a.kind === 'over_refund')) {
    return { action: 'escalate', why: 'More was refunded than captured. A human must check the ledger.' };
  }
  if (duplicates.includes(payment.reference) && ok('refund')) {
    return { action: 'refund', amount: ok('refund').recommendedAmount, why: ok('refund').reason };
  }
  if (ok('mark_invoice_paid')) return { action: 'mark_invoice_paid', why: ok('mark_invoice_paid').reason };
  if (payment.state === S.DISPUTED) return { action: 'escalate', why: 'Open dispute: gather evidence and respond before the deadline.' };
  if (ok('retry_charge')) return { action: 'retry_charge', why: ok('retry_charge').reason };
  if (payment.state === S.FAILED_SOFT) {
    return { action: 'wait', why: decisions.find((d) => d.action === 'retry_charge').reason };
  }
  if (payment.state === S.FAILED_HARD) {
    return { action: 'escalate', why: 'Hard decline: ask the customer for a new payment method.' };
  }
  return { action: 'none', why: `Payment is ${payment.state}; nothing needs doing.` };
}

/** Final gate before anything executes. Never trust the agent's choice alone. */
export function assertAllowed(evaluation, action, amount) {
  const d = evaluation.decisions.find((x) => x.action === action);
  if (!d || !d.allowed) throw new Error(`Blocked: ${d ? d.reason : `unknown action ${action}`}`);
  if (action === 'refund') {
    if (!(amount > 0)) throw new Error('Blocked: refund amount must be positive.');
    if (amount > d.maxAmount) throw new Error(`Blocked: refund ${amount} exceeds refundable ${d.maxAmount}.`);
  }
  return d;
}

export { isHardDecline };
