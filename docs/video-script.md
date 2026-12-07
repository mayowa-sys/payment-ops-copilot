# Demo video script (target 4:15, hard limit 5:00)

Record on the demo site (one-atlas-cbqo.atlassian.net). Before recording:
- Stripe connected on the settings page, and `scripts/stripe-seed.mjs` run once. Note the printed references; below, PAY-71xxxx / PAY-72xxxx / PAY-74xxxx stand for them.
- Tabs: (1) Tally Customer Service queue, (2) TALLY-1, (3) TALLY-3, (4) Payment risk board, (5) Stripe Dashboard → Payments (test mode), (6) the GitHub repo.
- Warm up: open each panel and the board once. Open Rovo on TALLY-1 with Payment Ops Copilot selected.

## 0:00–0:25 — The problem
> Good day. I'm Abdurrahman, a backend engineer in Lagos; I build payment systems.
> Payment support tickets are where money gets lost twice. A customer says "I was charged twice". The agent refunds, and it turns out one charge was a retry that never captured, or there's an open chargeback and the customer gets paid twice. The truth is in the provider's webhooks, but they arrive duplicated and out of order.
> Payment Ops Copilot reads them for you, inside Jira Service Management, and makes every refund happen exactly once.

## 0:25–1:05 — Triage before anyone opens the ticket (live)
1. In the queue, create a ticket: "Customer says PAY-72xxxx charged twice" (a real Stripe test payment).
2. Open it. Within a few seconds: labels `double-charge`, `payment-ops`, and an internal note.
> I didn't click anything. The app found the payment, rebuilt it from Stripe's webhooks, and wrote this internal note: two checkouts for the same invoice, both captured, three seconds apart. Safe next step: refund the duplicate. And it's internal, so the customer doesn't see it.

## 1:05–2:00 — The panel and an exactly-once refund on real Stripe
1. Open the panel. Point at: the **Stripe test mode** badge, the "What happened" summary, the lifecycle, each action's policy reason.
2. Click **Refund**. "Sent to Stripe as re_… (succeeded)."
3. Switch to the Stripe tab: the refund is there. Back to Jira: the panel shows **Refunded**, and a new internal note says "Stripe confirmed the refund".
> The refund went to Stripe with our idempotency key. So a double click, or a retried network call, can't refund twice. Not in Jira, and not at Stripe. And the ticket heard back from Stripe on its own.

## 2:00–2:40 — Guardrails say no
1. TALLY-3 (stolen card): Retry is disabled. "Retrying a hard decline is never safe."
> Retrying a stolen card isn't just useless; it gets merchants flagged for card testing.
2. The PAY-74xxxx ticket (dispute, from Stripe's dispute test card): Refund is disabled. "Refunding now can pay the customer twice."

## 2:40–3:10 — The risk board
Open **Payment risk**.
> Every open payment ticket, most urgent first, with the money at stake. Two tickets about the same dispute count its money once.

## 3:10–3:55 — Rovo agent
1. On TALLY-1, ask: "What happened to the payment on this ticket? Can you refund it?"
> It explains, quotes the policy, and sends me to the panel. The agent can't move money, by design. The LLM explains; tested code decides.
2. Ask: "Which open tickets have payment problems?" (it ranks the queue).
3. Ask: "Draft a reply to the customer." (a short reply with no internal jargon; point out it says the refund is on its way, not done, because the rules come from the payment's real state).

## 3:55–4:15 — How it's built and close
Show the repo README briefly.
> Forge triggers, a web trigger with Stripe signature verification, atomic idempotency in Forge KVS, and a core with 42 tests. Payment Ops Copilot: the facts from the webhooks, the policy in plain English, and refunds that happen once. Thanks for watching.

## If Stripe isn't connected
Use the built-in scenarios instead: TALLY-1 (double charge, refund is simulated), TALLY-3, TALLY-4, TALLY-5. For the live-triage moment, create "Customer wants a refund for PAY-1002".

## Reset before a retake
Refunds happen once by design. For a clean retake, run `stripe-seed.mjs` again for fresh payments. For the demo scenarios, ask Claude to reset the demo state.
