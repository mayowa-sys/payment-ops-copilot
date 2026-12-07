# Devpost submission draft — Payment Ops Copilot

> Draft for your review. Change anything that doesn't sound like you, and cut anything you wouldn't say out loud.

**Category:** Apps for Specialized Industries (finance). Also entering: Best Rovo Agent.

**Tagline:** Payment support in Jira that can't refund the same charge twice.

## Inspiration
I spend a lot of my time building software, especially payment systems. My main project, RailSwitch, is a billing and payment-recovery engine on Nigerian payment rails, and a huge part of it is making sure that a customer never gets charged twice in the even that webhooks arrive late or more than once.

While building it, I realised the payment code isn't where the worst mistakes can happen. They happen in support. A customer writes in saying "you charged me twice". The agent looks at the dashboard, sees two charges, and refunds one. Except one of those charges was a retry that never went through, or the customer has already opened a chargeback with their bank, and now they get their money back twice. Or someone retries a card the bank flagged as stolen, and the merchant gets flagged for card testing.

The information to avoid all of this exists. It's in the payment provider's webhooks. But nobody reads webhooks while answering a ticket, and even if they did, the webhooks arrive duplicated and out of order. So I wanted to build the thing that reads them for you, right on the ticket.

## What it does
When a ticket comes in that mentions a payment (a reference like PAY-1234, or a Stripe `pi_…` id), Payment Ops Copilot finds that payment and rebuilds what actually happened from its webhooks. Before anyone opens the ticket, it labels it (`double-charge`, `dispute`, `hard-decline` and so on) and leaves an internal note saying what happened, what the safe next step is, and what the policy won't allow.

On the ticket itself there's a panel with a plain-English summary, something like "Charged twice for invoice INV-8079: PAY-8079 and PAY-8080 each captured USD 80.00, 5 seconds apart. PAY-8080 is the duplicate." Below that it shows the payment's lifecycle and the actions you can take. Every action says whether it's allowed or blocked, and why. Refund is disabled during an open dispute. Retry is disabled on a stolen card.

The part I cared about most is that a refund happens once. If two agents click Refund at the same moment, or the network retries the request, only one refund goes through. That holds inside Jira, and it holds at Stripe too, because the app sends Stripe the same idempotency key.

It works with real Stripe. Stripe's webhooks come into the app, it checks their signatures, refuses anything from live mode, and replays them through the same logic. When you refund from the panel, Stripe processes it, and when Stripe confirms the refund, the ticket gets a note saying so. I tested this against a real Stripe test sandbox with real payments, declines, a dispute and a refund.

There's also a payment risk board that lists every open payment ticket, most urgent first, with how much money is at stake.

And there's a Rovo agent. You can ask it what happened on a ticket, which open tickets have payment problems, or to draft a reply to the customer. What it can't do is move money. It points you to the panel, and the panel checks the policy again before anything happens.

## How I built it
It's a Forge app. The Jira side is an issue panel, a global page for the risk board and an admin page for connecting Stripe, all in UI Kit. There's a trigger that runs when a ticket is created, a web trigger that receives Stripe's webhooks, Forge KVS for storage and secrets, and a Rovo agent with four actions.

The core logic doesn't depend on Forge at all. It's plain JavaScript: a payment state machine, the webhook replay (dedupe, ordering, spotting things that shouldn't be possible), the policy rules and the plain-English summaries. That made it easy to test, and it has 49 tests covering things like two clicks at once, a provider call that fails halfway, tampered webhook signatures and disputes that arrive before the payment they're about.

I wrote the Stripe signature check myself from Stripe's docs, rather than pulling in their SDK.

## Challenges I ran into
The Rovo agent kept looking up the wrong payment. On a double-charge ticket it would grab the other charge on the same invoice and explain that one instead. Rewording the prompt didn't fix it. So now the agent's actions read the ticket themselves, use the payment the ticket is actually about, and tell the model when they corrected it.

The agent also once drafted a reply telling a customer their refund "has been processed" when nobody had refunded anything yet. That's exactly the kind of thing this app exists to prevent, so I couldn't leave it to the prompt. The app now works out, from the payment's real state, what a reply must and must not say, and the agent has to follow that.

Connecting real Stripe turned up three problems my own test events never showed:
- **Every real webhook failed the signature check.** It took me a while to find out why. Forge removes the line breaks from the request body before my code sees it, and Stripe signs the body with its line breaks in. Because JSON can't contain a raw line break inside a string, I could put them back in exactly the right places and check the signature against the original bytes. A tampered body still fails, and there's a test for that.
- **A dispute showed up before its own payment.** Stripe's timestamps only go to the second, and its dispute test card opens the dispute in the same second as the charge. So the dispute looked like it happened first, and my replay rejected it as impossible. A dispute can only come after a charge, so if it's stamped up to two seconds early, the app now places it right after the charge. Anything further off still gets flagged.
- **Tickets got the same update twice.** Stripe reports a successful refund in two separate events, so the ticket got two "refund confirmed" notes. Now each fact is recorded once in storage before any ticket hears about it, which is the same trick the Refund button uses.

A smaller one: in Jira Service Management, comments created through the API are visible to the customer by default. Every note this app writes is marked internal.

## Accomplishments that I'm proud of
The model explains things, and tested code makes the decisions. There's no way to talk the agent into an unsafe refund, because the agent can't issue one.

The app is useful before anyone has opened the ticket. By the time an agent looks at it, it's already labelled and explained.

## What I learned
Keeping the money decisions out of the AI made the whole thing simpler to build and much easier to trust. And the feature I'm happiest with is the least exciting one: a refund happens once.

I also learned not to trust my own test events. Everything passed until real Stripe traffic arrived.

## What's next
- More payment providers behind the same interface, starting with Paystack.
- Dispute evidence packs built automatically from the payment's timeline.
- Alerts when a dispute is close to its response deadline.

## Links
- Repo: https://github.com/mayowa-sys/payment-ops-copilot
- Install link (Jira): https://developer.atlassian.com/console/install/18f847a3-300c-495f-a047-31ab926abb4a?signature=AYABeIps4BV6F0ODQEO5Nfu4DIkAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBnTLskDgFv2iW6aAO2uJPdgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDBxGJnAjGL0%2FMq7H6AIBEIA7TirJPlLa%2Fyx6aksmIAs4zUGMjkoV4jphSAats9AKHUZMaOVIT1KLcPqQkADAUGwceRtsjJj6QZAE3FYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEZ3ufgAIyOca4ssCSYVWMJAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMUHYYHbUX1TRQ437UAgEQgDtBSUis0Jyf5SF%2Fr%2F94javp8KVY9dXQz%2Be8RRMW0M%2FQ6pfX9iZGEJxxRSN2uGhFcqJadTcuOdafseU4gwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAdxmxLnfOgMUDNQaXXI8w8kAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyMoEl1vGTS6t%2BoFdQCARCAOzPbsIoXT1UypY7F4mj8645d0RVvWcRtAdPAPbaQDhRINXko1cWK4rUy3q8Eh0z3XIdWh7wliKR87p3%2FAgAAAAAMAAAQAAAAAAAAAAAAAAAAAB1WY1%2BfU%2FAG%2Fldwl2TrrqL%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJhN8JMe0DAEAaPUsTkF34v2mAleFWk9qbAZfV0P2FGFDhU5Q%2BH5%2BhyMimRXxtr5wGkGzOmER%2FotqpuIr66Hl%2Ff2oc%3D&product=jira
- Video: [YouTube URL]

## Built with
forge, jira-service-management, rovo, stripe, javascript, react, atlassian-ui-kit

## Gallery images
- `docs/assets/cover.png` (cover)
- `docs/assets/architecture.png` (how it works)
