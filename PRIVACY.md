# Privacy policy — Payment Ops Copilot

Last updated: 8 December 2026

Payment Ops Copilot is a Forge app for Jira, built for Codegeist 2026. It runs entirely on Atlassian's Forge platform.

## What the app reads
- The summary and description of the Jira work item you open, to find a payment reference (for example PAY-1002).
- Your Jira display name, when you click an action in the panel, so it can be written into the audit comment on that work item.

## What the app stores
- In Forge storage (hosted by Atlassian): Stripe webhook data (see below) if Stripe is connected, and a record of each action taken (payment reference, action, amount, time and policy reason) so the same action cannot run twice, and the simulated effect of that action on the demo data.
- It does **not** store your name, account ID, email or any other personal data in app storage.
- In Jira: internal comments and labels that the app adds when a ticket is created, when you take an action, when Stripe reports a change, or when you ask the Rovo agent to add a summary. They follow your site's own data policies.

## What the app sends elsewhere
Only to Stripe, and only if a Jira admin connects a Stripe **test-mode** account on the app's settings page: refund and retry requests go to Stripe's API, and Stripe sends payment webhooks to the app. Live-mode keys and live-mode events are refused. Otherwise the app makes no calls outside Atlassian and uses built-in demo data.

## Stripe data
Webhook data (payment ids, amounts, currency, decline codes, refund and dispute status, and the reference and invoice labels set in the payment's metadata). Customer names, emails and card details are not stored. is stored in Forge storage to rebuild each payment's timeline. Stripe keys are stored as encrypted Forge secrets and never shown again.

## Deleting data
Uninstalling the app removes its Forge storage. Comments it added stay in Jira until you delete them.

## Contact
Open an issue on the project's GitHub repository.
