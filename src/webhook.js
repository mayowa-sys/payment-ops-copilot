// Forge web trigger for Stripe webhooks.
import { verifyStripeSignature } from './stripe/signature.js';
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

const jqlQuote = (s) => `"\\"${String(s).replace(/["\\]/g, '')}\\""`;

export async function stripeWebhook(request) {
  const raw = request.body ?? '';
  const check = verifyStripeSignature(raw, header(request.headers, 'stripe-signature'), await stripeWebhookSecret());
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
  const notify = (result.events ?? []).map((e) => e.type).filter((t) => NOTIFY_EVENTS.includes(t));
  if (notify.length && result.reference) {
    try {
      const issues = await searchIssues(`text ~ ${jqlQuote(result.reference)} AND statusCategory != Done`, 'app', 10);
      if (issues.length) {
        const ctx = await contextFor(result.reference);
        await Promise.all(issues.map((i) => addInternalComment(i.key, stripeUpdateComment(ctx, [...new Set(notify)]), 'app')));
      }
    } catch (e) {
      console.warn(`ticket update failed: ${e.message}`);
    }
  }
  return reply(200, { received: true, ...(result.ignored ? { ignored: true } : { reference: result.reference }) });
}
