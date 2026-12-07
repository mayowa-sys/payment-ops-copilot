# Devpost submission draft — Payment Ops Copilot

> Draft. Rewrite anything that doesn't sound like you before submitting.

**Category:** Apps for Specialized Industries (finance). Also entering: Best Rovo Agent.
**Tagline:** Rebuilds what really happened to a payment from its webhooks, and makes refunds and retries safe to click, inside the Jira ticket.

## Inspiration
I build payment-recovery systems in Lagos. The costliest bugs I've seen weren't in the payment code. They were in support: an agent refunding a "double charge" that was really a failed retry, retrying a stolen-card decline, or refunding during an open chargeback. The facts were all in the provider's webhooks, but those arrive duplicated and out of order, and nobody reads them on a ticket.

## What it does
- **Issue panel:** finds the payment reference on the ticket and replays the provider's webhook events: duplicates ignored, late events ordered, anomalies flagged. It shows the current state, the timeline, other payments for the same invoice, and flags such as *double charge*.
- **Policy guardrails:** every action (retry, refund, mark invoice paid, escalate) is allowed or blocked, with the reason in plain English. Hard declines are never retried; refunds are blocked during disputes; a retry is blocked once another payment has paid the invoice.
- **Exactly-once actions:** each action runs through an idempotency key stored in Forge KVS, so a double click or retried request can't refund twice. Every action leaves an audit comment with who did it.
- **Rovo agent:** explains what happened using two read actions (payment timeline, support policy) and can add a summary comment. It cannot move money: people click the panel's buttons, which apply the policy again.

## How we built it
- Forge (Jira issue panel with UI Kit, `rovo:agent` with three actions, Forge KVS).
- A Forge-independent core in JavaScript: a payment state machine, webhook replay, and a policy engine. 23 tests with `node --test`.
- A mock provider with six scenarios: double charge, insufficient funds, stolen card, open dispute, paid-but-invoice-open, and duplicated/out-of-order webhooks.

## Challenges
- Rovo's agent checks rejected my first prompt, which described the agent as recommending refunds. I rewrote it as a read-and-explain assistant, which turned out to be the better design anyway: the LLM explains, the deterministic policy decides.
- Forge's CommonJS packages under an ES-module app needed a small interop shim.

## Accomplishments
- The same guardrails protect both the panel and the agent, so there's no path where the model talks someone into an unsafe action.
- Actions are idempotent by key, not by UI state.

## What we learned
Keeping the money-moving decisions out of the model and in plain, tested code made the agent simpler to build and easier to trust.

## What's next
- Real provider adapters (Stripe, Paystack, Nomba) storing webhooks in Forge SQL.
- An atomic conditional write for the idempotency key, to close the window where two simultaneous clicks could both pass the check.
- A JSM queue view listing every ticket with a double-charge flag.

## Links
- Repo: https://github.com/mayowa-sys/payment-ops-copilot
- Install link: [from the developer console's Distribution page]
- Video: [YouTube URL]

## Built with
forge, jira, rovo, javascript, react, atlassian-ui-kit
