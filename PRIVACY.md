# Privacy policy — Payment Ops Copilot

Last updated: 7 December 2026

Payment Ops Copilot is a Forge app for Jira, built for Codegeist 2026. It runs entirely on Atlassian's Forge platform.

## What the app reads
- The summary and description of the Jira work item you open, to find a payment reference (for example PAY-1002).
- Your Jira display name, when you click an action in the panel, so it can be written into the audit comment on that work item.

## What the app stores
- In Forge storage (hosted by Atlassian): a record of each action taken (payment reference, action, amount, time and policy reason) so the same action cannot run twice, and the simulated effect of that action on the demo data.
- It does **not** store your name, account ID, email or any other personal data in app storage.
- In Jira: comments that the app adds to work items when you take an action or ask the Rovo agent to add a summary. These are ordinary Jira comments and follow your site's own data policies.

## What the app sends elsewhere
Nothing. The app makes no calls outside Atlassian. Payment data comes from a built-in demo provider; no real payments or customer data are involved.

## Deleting data
Uninstalling the app removes its Forge storage. Comments it added stay in Jira until you delete them.

## Contact
Open an issue on the project's GitHub repository.
