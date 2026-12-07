// Forge web trigger for Stripe webhooks.
import { kvs } from '@forge/kvs';
import { verifyStripeWebhook } from './stripe/signature.js';
import { ingestStripeEvent } from './stripe/store.js';
import { stripeWebhookSecret } from './settings.js';
import { contextFor } from './data.js';
import { searchIssues, addInternalComment } from './jira.js';
import { stripeUpdateComment, NOTIFY_EVENTS } from './adf.js';

const reply = (statusCode, obj) => ({
  statusCode,
  headers: { 'Content-Type': ['application/json'] },
  body: JSON.stringify(obj),
});

const header = (headers, name) => {
  const v = Object.entries(headers ?? {}).find(([k]) => k.toLowerCase() === name)?.[1];
  return Array.isArray(v) ? v[0] : v;
};

// Stripe restates facts (refund.created and refund.updated can both say "refund succeeded").
// Each fact's eventId is claimed atomically, so tickets hear about it exactly once.
const NOTIFIED = 'stripe:notified:';
async function claimFact(eventId) {
  try {
    await kvs.set(`${NOTIFIED}${eventId}`, true, { keyPolicy: 'FAIL_IF_EXISTS' });
    return true;
  } catch (e) {
    if (await kvs.get(`${NOTIFIED}${eventId}`)) return false;
    throw e;
  }
}

const jqlQuote = (s) => `"\\"${String(s).replace(/["\\]/g, '')}\\""`;

export async function stripeWebhook(request) {
  const raw = request.body ?? '';
  const check = verifyStripeWebhook(raw, header(request.headers, 'stripe-signature'), await stripeWebhookSecret());
  if (!check.ok) {
    console.warn(`stripe webhook refused: ${check.reason}`);
    return reply(400, { error: check.reason });
  }
  let evt;
  try {
    evt = JSON.parse(raw);
  } catch {
    return reply(400, { error: 'body is not JSON' });
  }
  if (evt.livemode) return reply(422, { error: 'live-mode events are refused; this app runs on Stripe test mode only' });

  const result = await ingestStripeEvent(evt);
  console.log(`stripe ${evt.type} ${evt.id}: ${result.ignored ? 'ignored' : `${result.reference} +${result.events.length} events`}`);

  // Close the loop: tell any open ticket about this payment what Stripe just reported.
  const facts = (result.events ?? []).filter((e) => NOTIFY_EVENTS.includes(e.type));
  if (facts.length && result.reference) {
    const claimed = [];
    try {
      for (const f of facts) if (await claimFact(f.eventId)) claimed.push(f);
      if (claimed.length) {
        const issues = await searchIssues(`text ~ ${jqlQuote(result.reference)} AND statusCategory != Done`, 'app', 10);
        if (issues.length) {
          const ctx = await contextFor(result.reference);
          const types = [...new Set(claimed.map((f) => f.type))];
          await Promise.all(issues.map((i) => addInternalComment(i.key, stripeUpdateComment(ctx, types), 'app')));
        }
      }
    } catch (e) {
      // Let Stripe's retry deliver the update instead of losing it.
      await Promise.all(claimed.map((f) => kvs.delete(`${NOTIFIED}${f.eventId}`).catch(() => {})));
      console.warn(`ticket update failed: ${e.message}`);
      return reply(503, { error: 'stored, but ticket update failed; retry' });
    }
  }
  return reply(200, { received: true, ...(result.ignored ? { ignored: true } : { reference: result.reference }) });
}
