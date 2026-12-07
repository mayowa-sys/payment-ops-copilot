// Runs when a work item is created: finds the payment, labels the ticket and adds an
// internal triage note, before anyone opens it.
import { readIssue, addLabels, addInternalComment } from './jira.js';
import { extractReference } from './core/service.js';
import { triageLabels } from './core/narrative.js';
import { triageComment } from './adf.js';
import { contextFor } from './data.js';

export async function triageIssue(issueKey) {
  const issue = await readIssue(issueKey, 'app');
  if (issue.labels.includes('payment-ops')) return { skipped: 'already triaged' };
  const reference = extractReference(issue.text);
  if (!reference) return { skipped: 'no payment reference' };
  const ctx = await contextFor(reference);
  if (!ctx.found) return { skipped: `unknown payment ${reference}` };
  const labels = triageLabels(ctx);
  await addLabels(issueKey, labels, 'app');
  await addInternalComment(issueKey, triageComment(ctx), 'app');
  return { reference, labels };
}

export async function onIssueCreated(event) {
  const key = event?.issue?.key;
  if (!key) return;
  try {
    const r = await triageIssue(key);
    console.log(`triage ${key}: ${JSON.stringify(r)}`);
  } catch (e) {
    console.error(`triage ${key} failed: ${e.message}`);
  }
}
