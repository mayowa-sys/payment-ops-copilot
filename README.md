# Payment Ops Copilot

A Forge app for **Jira Service Management** that helps payment support teams handle "I was charged twice" and "my payment failed" tickets safely.

- **Issue panel:** rebuilds the payment's lifecycle from provider webhooks. It ignores duplicate events, handles out-of-order ones, and shows the current state, the timeline and any anomalies.
- **Guardrails:** each action (retry, refund, mark invoice paid, escalate) is allowed or blocked, with a plain-English reason. For example, a hard decline is never retried, a refund is blocked during an open dispute, and a retry is blocked once another payment has already paid the invoice.
- **Exactly-once execution:** every action runs through an idempotency key, so a double click or a retried request can't refund twice. Each action leaves an audit comment on the ticket.
- **Rovo agent:** investigates the ticket with three actions (timeline, safe actions, log decision), explains what happened, and recommends the next safe step. The agent **cannot move money**. A human uses the panel buttons, and those re-check the guardrails.

Built for Codegeist 2026, in the *Apps for Specialized Industries* category (finance). It also targets the *Best Rovo Agent* bonus.

> Demo data only: `src/core/mockProvider.js` is a synthetic provider with six scenarios. No real payments or customer data are involved.

## Layout
```
manifest.yml               Forge modules: jira:issuePanel, rovo:agent, 3 actions
src/core/payment.js        state machine + webhook replay (dedupe, ordering, anomalies)
src/core/policy.js         guardrails + recommendation engine
src/core/service.js        builds context; exactly-once executeAction
src/core/mockProvider.js   synthetic payments, events, invoices
src/index.js               panel resolver (reads issue, executes actions, writes audit comment)
src/actions.js             Rovo action handlers
src/frontend/panel.jsx     UI Kit panel
prompts/agent-prompt.md    agent instructions
test/core.test.js          15 tests (node --test)
```

## Demo scenarios (put the reference in the ticket summary)
| Ref | Scenario | Expected recommendation |
|---|---|---|
| PAY-1002 | Two checkouts both succeeded for INV-501 | Refund 15000 (double charge) |
| PAY-2001 | Insufficient funds | Retry (after backoff) |
| PAY-3001 | Stolen card | Retry blocked; escalate for a new payment method |
| PAY-4001 | Open dispute | Refund blocked; respond to the dispute |
| PAY-5001 | Provider paid, invoice still "open" | Mark invoice paid (don't charge again) |
| PAY-6001 | Duplicated and out-of-order webhooks | None: it resolves to one clean success |

## Run the tests
```bash
npm test
```

## Set up and deploy (about 15 minutes)
1. Forge needs **Node 22 or 24**, but this Mac has Node 20. Install Node 22 with `nvm install 22 && nvm use 22`, or with `brew install node@22`.
2. Create a free Atlassian Cloud developer site at https://developer.atlassian.com/cloud/. Add Jira Service Management and Rovo.
3. Create an API token at https://id.atlassian.com/manage-profile/security/api-tokens, then run `forge login`.
4. Run `forge register` to replace the placeholder `app.id` in manifest.yml.
5. Run `forge lint`, then `forge deploy`.
6. Run `forge install`, pick Jira, and enter your site URL.
7. In your JSM project, create tickets such as "Customer says PAY-1002 charged twice". Open each one and you'll see the panel. Ask the Rovo agent "Was this customer charged twice?"

During development, `forge tunnel` reloads the app on every code change.

## Known limitations and next steps
- `executeAction` checks the idempotency key and then writes it. Two exactly simultaneous clicks could both pass the check. Fix this with a KVS transaction or a conditional set before submitting. It's a good thing to talk about in the video.
- The provider is mocked. A real adapter (Stripe, Paystack or Nomba webhooks stored in Forge SQL) would replace `mockProvider.js` behind the same interface.
- Possible stretch goals: expose the actions through the `rovo:mcp` module (a $1.5k bonus), and a JSM queue page listing every ticket with a double-charge flag.

## Submission checklist (deadline 22 Dec 2026, 12:00 pm PT, which is 9:00 pm Lagos time)
- [ ] App deployed, with an installation link that works on a fresh site
- [ ] Demo video under 5 minutes, public on YouTube: the problem, the panel on 3 scenarios, the agent conversation, guardrails blocking an unsafe action
- [ ] Devpost submission: the category, a description, the repo link and the install link
