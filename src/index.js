// Resolvers for the issue panel, the risk board and the settings page.
import { Resolver, webTrigger } from './forge-interop.js';
import { kvs } from '@forge/kvs';
import { buildContext, executeAction, extractReference } from './core/service.js';
import { EFFECTS_KEY, effectsFor, mergeEffects, pendingRefundEffect } from './core/effects.js';
import { auditComment } from './adf.js';
import { currentProvider, loadEffects, riskBoard } from './data.js';
import { readIssue, addInternalComment, actorName } from './jira.js';
import { triageIssue } from './triage.js';
import { refundPayment, retryPayment } from './stripe/api.js';
import { SECRET_KEYS, stripeApiKey, stripeWebhookSecret, validateApiKey, validateWebhookSecret } from './settings.js';

// Exactly-once claims in Forge KVS: FAIL_IF_EXISTS makes the first writer win.
const store = {
  get: (k) => kvs.get(k),
  claim: async (k, v) => {
    try {
      await kvs.set(k, v, { keyPolicy: 'FAIL_IF_EXISTS' });
      return null;
    } catch (e) {
      const existing = await kvs.get(k);
      if (existing) return existing;
      throw e;
    }
  },
  update: (k, v) => kvs.set(k, v),
  release: (k) => kvs.delete(k),
};

async function perform(record, ctx) {
  const key = ctx.source === 'stripe' && ['refund', 'retry_charge'].includes(record.action) ? await stripeApiKey() : null;
  if (key) {
    const args = { stripeId: ctx.stripeId, amount: record.amount, currency: record.currency, idempotencyKey: record.key };
    if (record.action === 'retry_charge') return retryPayment(key, args);
    const reason = ctx.flags.includes('double_charge') ? 'duplicate' : 'requested_by_customer';
    const out = await refundPayment(key, { ...args, reason });
    await kvs.set(EFFECTS_KEY, mergeEffects(await loadEffects(), pendingRefundEffect(record, out.stripeObject)));
    return out;
  }
  // No Stripe key (or a demo payment): apply what the provider would report back.
  await kvs.set(EFFECTS_KEY, mergeEffects(await loadEffects(), effectsFor(record, ctx)));
  return { simulated: record.action !== 'escalate' };
}

const resolver = new Resolver();

// Settings live on the Jira admin page; refuse them from any other module.
const SETTINGS_MODULE = 'payment-ops-settings';
const adminOnly = (fn) => async (req) => {
  if (req.context?.moduleKey !== SETTINGS_MODULE) throw new Error('Settings can only be changed from the app settings page.');
  return fn(req);
};

resolver.define('getPaymentContext', async ({ context, payload }) => {
  const issueKey = context.extension.issue.key;
  const issue = await readIssue(issueKey);
  const reference = payload?.reference ?? extractReference(issue.text);
  if (!reference) return { found: false, issueKey, reason: 'No payment reference (PAY-1234 or a Stripe pi_… id) found on this ticket.' };
  const ctx = buildContext(await currentProvider(), reference);
  return { issueKey, triaged: issue.labels.includes('payment-ops'), stripeConnected: Boolean(await stripeApiKey()), ...ctx };
});

resolver.define('executeAction', async ({ context, payload }) => {
  const issueKey = context.extension.issue.key;
  const result = await executeAction(
    await currentProvider(),
    store,
    { reference: payload.reference, action: payload.action, amount: payload.amount, actor: await actorName() },
    new Date(),
    perform,
  );
  if (!result.replayed) await addInternalComment(issueKey, auditComment(result));
  return result;
});

resolver.define('triageThisTicket', async ({ context }) => triageIssue(context.extension.issue.key));

resolver.define('getBoard', async () => riskBoard('user'));

resolver.define('getSettings', adminOnly(async () => ({
  webhookUrl: await webTrigger.getUrl('stripe-webhook'),
  webhookSecretSet: Boolean(await stripeWebhookSecret()),
  apiKeySet: Boolean(await stripeApiKey()),
})));

resolver.define('saveSettings', adminOnly(async ({ payload }) => {
  const webhookSecret = String(payload?.webhookSecret ?? '').trim();
  const apiKey = String(payload?.apiKey ?? '').trim();
  const error = validateWebhookSecret(webhookSecret) ?? validateApiKey(apiKey);
  if (error) return { ok: false, error };
  if (webhookSecret) await kvs.setSecret(SECRET_KEYS.webhook, webhookSecret);
  if (apiKey) await kvs.setSecret(SECRET_KEYS.api, apiKey);
  return { ok: true };
}));

resolver.define('clearSettings', adminOnly(async () => {
  await Promise.all([kvs.deleteSecret(SECRET_KEYS.webhook), kvs.deleteSecret(SECRET_KEYS.api)]);
  return { ok: true };
}));

export const handler = resolver.getDefinitions();
