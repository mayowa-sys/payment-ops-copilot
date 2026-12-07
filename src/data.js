// Loads everything the core needs: demo scenarios, Stripe webhook data and the
// effects of panel actions, behind one provider.
import { kvs } from '@forge/kvs';
import { createMockProvider } from './core/mockProvider.js';
import { buildContext, extractReference } from './core/service.js';
import { EFFECTS_KEY, emptyEffects, combinedOverrides } from './core/effects.js';
import { loadStripeData } from './stripe/store.js';
import { rankTickets } from './core/narrative.js';
import { searchIssues } from './jira.js';

export const baseProvider = createMockProvider();

export async function loadEffects() {
  return (await kvs.get(EFFECTS_KEY)) ?? emptyEffects();
}

export async function currentProvider() {
  const [stripe, effects] = await Promise.all([loadStripeData(), loadEffects()]);
  return createMockProvider(combinedOverrides(baseProvider, stripe, effects));
}

export async function contextFor(reference, provider) {
  return buildContext(provider ?? (await currentProvider()), reference);
}

/** Open tickets that mention a payment, ranked for the risk board. */
export async function riskBoard(who = 'user') {
  const [issues, provider] = await Promise.all([
    searchIssues('statusCategory != Done ORDER BY created DESC', who),
    currentProvider(),
  ]);
  const rows = issues
    .map((i) => ({ issueKey: i.key, summary: i.summary, ref: extractReference(i.text) }))
    .filter((r) => r.ref)
    .map((r) => ({ ...r, ctx: buildContext(provider, r.ref) }));
  return rankTickets(rows);
}
