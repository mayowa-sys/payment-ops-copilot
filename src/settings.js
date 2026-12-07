// Stripe credentials: entered by a Jira admin on the app's settings page and kept as
// Forge KVS secrets (encrypted, never sent back to the browser). Forge environment
// variables work as a fallback for developers.
import { kvs } from '@forge/kvs';

export const SECRET_KEYS = { webhook: 'settings:stripe-webhook-secret', api: 'settings:stripe-api-key' };

export async function stripeWebhookSecret() {
  return (await kvs.getSecret(SECRET_KEYS.webhook)) ?? process.env.STRIPE_WEBHOOK_SECRET ?? null;
}

export async function stripeApiKey() {
  return (await kvs.getSecret(SECRET_KEYS.api)) ?? process.env.STRIPE_API_KEY ?? null;
}

/** Test-mode keys only: this app must never be able to move real money. */
export function validateApiKey(key) {
  if (!key) return null;
  if (!/^(sk|rk[a-z]*)_test_[A-Za-z0-9]+$/.test(key)) return 'Only Stripe test-mode keys (sk_test_… or rk_test_…) are accepted.';
  return null;
}

export function validateWebhookSecret(secret) {
  if (!secret) return null;
  if (!/^whsec_[A-Za-z0-9+/=]+$/.test(secret)) return 'A webhook signing secret starts with whsec_.';
  return null;
}
