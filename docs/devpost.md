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
- Install link (Jira): https://developer.atlassian.com/console/install/18f847a3-300c-495f-a047-31ab926abb4a?signature=AYABeIps4BV6F0ODQEO5Nfu4DIkAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBnTLskDgFv2iW6aAO2uJPdgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDBxGJnAjGL0%2FMq7H6AIBEIA7TirJPlLa%2Fyx6aksmIAs4zUGMjkoV4jphSAats9AKHUZMaOVIT1KLcPqQkADAUGwceRtsjJj6QZAE3FYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEZ3ufgAIyOca4ssCSYVWMJAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMUHYYHbUX1TRQ437UAgEQgDtBSUis0Jyf5SF%2Fr%2F94javp8KVY9dXQz%2Be8RRMW0M%2FQ6pfX9iZGEJxxRSN2uGhFcqJadTcuOdafseU4gwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAdxmxLnfOgMUDNQaXXI8w8kAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyMoEl1vGTS6t%2BoFdQCARCAOzPbsIoXT1UypY7F4mj8645d0RVvWcRtAdPAPbaQDhRINXko1cWK4rUy3q8Eh0z3XIdWh7wliKR87p3%2FAgAAAAAMAAAQAAAAAAAAAAAAAAAAAB1WY1%2BfU%2FAG%2Fldwl2TrrqL%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJhN8JMe0DAEAaPUsTkF34v2mAleFWk9qbAZfV0P2FGFDhU5Q%2BH5%2BhyMimRXxtr5wGkGzOmER%2FotqpuIr66Hl%2Ff2oc%3D&product=jira
- Video: [YouTube URL]

## Built with
forge, jira, rovo, javascript, react, atlassian-ui-kit
