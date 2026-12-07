# Devpost submission draft — Payment Ops Copilot

> Draft. Rewrite anything that doesn't sound like you before submitting.

**Category:** Apps for Specialized Industries (finance). Also entering: Best Rovo Agent.
**Tagline:** Payment support in Jira that can't refund twice: it rebuilds what really happened from Stripe's webhooks, triages the ticket before anyone opens it, and runs every refund exactly once.

## Inspiration
I build payment-recovery systems in Lagos. The costliest mistakes I've seen weren't in the payment code. They were in support: refunding a "double charge" that was really a failed retry, retrying a stolen card (which gets merchants flagged for card testing), refunding during an open chargeback so the customer is paid twice. The facts were all in the provider's webhooks, but webhooks arrive duplicated and out of order, and nobody reads them on a ticket.

## What it does
- **Triages new tickets on its own.** When a ticket mentions a payment (PAY-1234 or a Stripe `pi_…` id), the app labels it (`double-charge`, `dispute`, `hard-decline`…) and adds an internal note with what happened, the safe next step and what policy blocks, before an agent opens it.
- **Issue panel:** a plain-English summary ("Charged twice for invoice INV-701: PAY-7101 and PAY-7102 each captured USD 49.00, 3 seconds apart. PAY-7102 is the duplicate."), the payment lifecycle, and each action allowed or blocked with the policy reason.
- **Exactly-once, end to end.** Every action atomically claims an idempotency key in Forge KVS, so two simultaneous clicks can't both run. The same key goes to Stripe as `Idempotency-Key`, so even a retried network call can't refund twice.
- **Real Stripe data.** A Forge web trigger receives Stripe test-mode webhooks, verifies their signatures, refuses live mode, and rebuilds each payment through the same state machine. When Stripe confirms a refund or reports a dispute, the ticket gets an internal update, exactly once per fact. Tested end to end against a real Stripe sandbox: real payments, declines, a dispute and a refund.
- **Payment risk board:** every open payment ticket, most urgent first, with the money at stake.
- **Rovo agent:** explains a ticket, finds problem tickets across the queue, drafts a customer reply and adds internal notes. Replies follow rules computed from the payment's real state (for example, never "you've been refunded" before Stripe confirms it). It cannot move money. People click the panel's buttons, which apply the policy again.

## How we built it
- Forge: Jira issue panel, global page and admin page (UI Kit), an issue-created trigger, a web trigger for Stripe, Forge KVS (atomic `FAIL_IF_EXISTS` claims, encrypted secrets), and a Rovo agent with four actions.
- A Forge-independent core in JavaScript: payment state machine, webhook replay with dedupe and ordering, policy engine, narrative and triage. 49 tests with `node --test`, including concurrent clicks, customer-reply rules, newline-stripped webhook bodies, failed provider calls, signature tampering and replay, and out-of-order Stripe disputes.
- Stripe: signature verification written from the spec (HMAC-SHA256, constant-time compare, replay window), a mapper from Stripe events to provider-neutral events, and refunds through Stripe's API.

## Challenges
- **Rovo's model guessed the wrong payment.** On a double-charge ticket it kept looking up the *other* charge on the same invoice. Prompting didn't fix it, so the actions now read the ticket and correct the reference, and tell the model when they did.
- **Stripe restates facts.** `refund.created` and `refund.updated` both say "a refund was requested". Event ids are derived from Stripe's object ids, so the replay counts that fact once and reports the restatement as a duplicate.
- **Forge web triggers strip newlines from the request body.** Stripe signs its pretty-printed JSON byte for byte, so every real delivery failed verification, even though our own signed test events passed. Newlines inside JSON strings are always escaped, so every newline Stripe sent was layout. The app puts them back in their fixed positions and verifies the HMAC over the exact original bytes. That's no weaker, and there's a test that a tampered body still fails.
- **Stripe's clock has one-second resolution.** With Stripe's dispute test card, the dispute is stamped a second *before* the capture, so the replay rejected it as impossible. A dispute or refund can only follow a capture, so one stamped within two seconds before it is moved to just after it. Anything further off is still reported as an anomaly.
- **Stripe restates outcomes.** In test mode `refund.created` already says "succeeded", then `refund.updated` says it again, and the ticket got two confirmation notes. Each fact is now claimed atomically in KVS before a ticket is told, the same exactly-once mechanism as the refund button.
- **JSM comments are public by default** when created through the API. Every comment the app writes is marked internal.
- **The agent promised refunds that hadn't happened.** An early reply draft told a customer the duplicate charge "has been refunded". The timeline action now returns deterministic must-say / must-not-say rules for the payment's state, and the prompt requires following them.
- **Check-then-write isn't exactly-once.** The first version checked the key and then wrote it; two clicks in the same millisecond could both pass. It now claims the key atomically and releases it only if the provider call fails.

## Accomplishments
- The LLM explains; deterministic, tested code decides. There is no path where the model talks someone into an unsafe refund.
- The app is useful before anyone opens the ticket.

## What we learned
Keeping money-moving decisions out of the model made the agent simpler to build and easier to trust. The most valuable feature was the boring one: making sure a refund happens once.

## What's next
- More providers behind the same interface (Paystack, Adyen).
- Dispute evidence packs assembled from the timeline.
- SLA alerts when a disputed payment is close to its response deadline.

## Links
- Repo: https://github.com/mayowa-sys/payment-ops-copilot
- Install link (Jira): https://developer.atlassian.com/console/install/18f847a3-300c-495f-a047-31ab926abb4a?signature=AYABeIps4BV6F0ODQEO5Nfu4DIkAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBnTLskDgFv2iW6aAO2uJPdgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDBxGJnAjGL0%2FMq7H6AIBEIA7TirJPlLa%2Fyx6aksmIAs4zUGMjkoV4jphSAats9AKHUZMaOVIT1KLcPqQkADAUGwceRtsjJj6QZAE3FYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEZ3ufgAIyOca4ssCSYVWMJAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMUHYYHbUX1TRQ437UAgEQgDtBSUis0Jyf5SF%2Fr%2F94javp8KVY9dXQz%2Be8RRMW0M%2FQ6pfX9iZGEJxxRSN2uGhFcqJadTcuOdafseU4gwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAdxmxLnfOgMUDNQaXXI8w8kAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyMoEl1vGTS6t%2BoFdQCARCAOzPbsIoXT1UypY7F4mj8645d0RVvWcRtAdPAPbaQDhRINXko1cWK4rUy3q8Eh0z3XIdWh7wliKR87p3%2FAgAAAAAMAAAQAAAAAAAAAAAAAAAAAB1WY1%2BfU%2FAG%2Fldwl2TrrqL%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJhN8JMe0DAEAaPUsTkF34v2mAleFWk9qbAZfV0P2FGFDhU5Q%2BH5%2BhyMimRXxtr5wGkGzOmER%2FotqpuIr66Hl%2Ff2oc%3D&product=jira
- Video: [YouTube URL]

## Built with
forge, jira-service-management, rovo, stripe, javascript, react, atlassian-ui-kit

## Gallery images
- `docs/assets/cover.png` (cover)
- `docs/assets/architecture.png` (how it works)
