// Jira helpers shared by the panel, the board, triage, the webhook and the agent.
import { api, route } from './forge-interop.js';

const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };
const as = (who) => (who === 'app' ? api.asApp() : api.asUser());

export async function readIssue(issueKey, who = 'user') {
  const res = await as(who).requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description,labels`);
  if (!res.ok) throw new Error(`Could not read ${issueKey}: ${res.status}`);
  const issue = await res.json();
  return {
    key: issue.key,
    summary: issue.fields.summary ?? '',
    labels: issue.fields.labels ?? [],
    text: `${issue.fields.summary ?? ''} ${adfText(issue.fields.description)}`,
  };
}

export function adfText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text ?? '';
  return (node.content ?? []).map(adfText).join(' ');
}

/**
 * Adds a comment that only the team can see. In Jira Service Management, comments
 * added through the API are public to the customer unless marked internal.
 */
export async function addInternalComment(issueKey, body, who = 'user') {
  const res = await as(who).requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ body, properties: [{ key: 'sd.public.comment', value: { internal: true } }] }),
  });
  return res.ok;
}

export async function addLabels(issueKey, labels, who = 'app') {
  if (!labels.length) return true;
  const res = await as(who).requestJira(route`/rest/api/3/issue/${issueKey}`, {
    method: 'PUT',
    headers: JSON_HEADERS,
    body: JSON.stringify({ update: { labels: labels.map((l) => ({ add: l })) } }),
  });
  return res.ok;
}

export async function searchIssues(jql, who = 'user', max = 100) {
  const res = await as(who).requestJira(
    route`/rest/api/3/search/jql?jql=${jql}&fields=summary,description,labels&maxResults=${max}`,
  );
  if (!res.ok) throw new Error(`Search failed: ${res.status}`);
  const json = await res.json();
  return (json.issues ?? []).map((i) => ({
    key: i.key,
    summary: i.fields.summary ?? '',
    labels: i.fields.labels ?? [],
    text: `${i.fields.summary ?? ''} ${adfText(i.fields.description)}`,
  }));
}

export async function actorName() {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/myself`);
    if (res.ok) return (await res.json()).displayName ?? 'unknown';
  } catch {
    // fall through
  }
  return 'unknown';
}
