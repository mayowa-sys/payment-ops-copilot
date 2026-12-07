// Resolver for the Jira issue panel.
import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { createMockProvider } from './core/mockProvider.js';
import { buildContext, executeAction, extractReference } from './core/service.js';
import { auditComment } from './adf.js';

const provider = createMockProvider();
const store = { get: (k) => kvs.get(k), set: (k, v) => kvs.set(k, v) };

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
  return { issueKey, ...buildContext(provider, reference) };
});

resolver.define('executeAction', async ({ context, payload }) => {
  const issueKey = context.extension.issue.key;
  const result = await executeAction(provider, store, {
    reference: payload.reference,
    action: payload.action,
    amount: payload.amount,
    actor: context.accountId,
  });
  if (!result.replayed) {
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
