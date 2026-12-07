// Resolver for the Jira issue panel.
import { api, route, Resolver } from './forge-interop.js';
import { kvs } from '@forge/kvs';
import { createMockProvider } from './core/mockProvider.js';
import { buildContext, executeAction, extractReference } from './core/service.js';
import { auditComment } from './adf.js';
import { EFFECTS_KEY, emptyEffects, effectsFor, mergeEffects, providerOverrides } from './core/effects.js';

const baseProvider = createMockProvider();
const store = { get: (k) => kvs.get(k), set: (k, v) => kvs.set(k, v) };

// Base demo data plus whatever earlier panel actions have done to it.
async function loadEffects() {
  return (await kvs.get(EFFECTS_KEY)) ?? emptyEffects();
}
async function currentProvider() {
  return createMockProvider(providerOverrides(baseProvider, await loadEffects()));
}

async function actorName(accountId) {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/myself`);
    if (res.ok) return (await res.json()).displayName ?? accountId;
  } catch {
    // fall through
  }
  return accountId;
}

async function readIssueText(issueKey) {
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description`);
  if (!res.ok) throw new Error(`Could not read ${issueKey}: ${res.status}`);
  const issue = await res.json();
  return `${issue.fields.summary ?? ''} ${JSON.stringify(issue.fields.description ?? '')}`;
}

const resolver = new Resolver();

resolver.define('getPaymentContext', async ({ context, payload }) => {
  const issueKey = context.extension.issue.key;
  const reference = payload?.reference ?? extractReference(await readIssueText(issueKey));
  if (!reference) return { found: false, issueKey, reason: 'No payment reference (PAY-xxxx) found on this ticket.' };
  return { issueKey, ...buildContext(await currentProvider(), reference) };
});

resolver.define('executeAction', async ({ context, payload }) => {
  const issueKey = context.extension.issue.key;
  const provider = await currentProvider();
  const result = await executeAction(provider, store, {
    reference: payload.reference,
    action: payload.action,
    amount: payload.amount,
    actor: await actorName(context.accountId),
  });
  if (!result.replayed) {
    const ctx = buildContext(provider, payload.reference);
    await kvs.set(EFFECTS_KEY, mergeEffects(await loadEffects(), effectsFor(result, ctx)));
    await api
      .asUser()
      .requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: auditComment(result) }),
      });
  }
  return result;
});

export const panelHandler = resolver.getDefinitions();
