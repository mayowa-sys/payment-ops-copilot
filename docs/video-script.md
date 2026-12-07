# Demo video script (target 4:15, hard limit 5:00)

Record on the demo site (one-atlas-cbqo.atlassian.net). Before recording:
- Stripe is connected on the demo site (test-mode sandbox). Real test payments are ready:
  - **PAY-8080**: the duplicate of a real USD 80 double charge (with PAY-8079), **with no ticket yet**. Create its ticket live.
  - **TALLY-13** (PAY-758445): real Stripe dispute.
  - **TALLY-10** (PAY-748445): real stolen-card decline.
  - **TALLY-14** (PAY-827516): a spare real double charge, if you need a second take of the refund.
- The sandbox expires 7 days after it's made, so ask Claude for a fresh one the day before you record.
- Chrome tabs: (1) the Tally queue, (2) TALLY-10, (3) TALLY-13, (4) Payment risk board, (5) TALLY-14 with Rovo open, (6) the GitHub repo.
- A Terminal window in `~/Movies/codegeist`, font enlarged, ready to run `./show-refund.sh`. It reads the latest refunds straight from Stripe's API. The Stripe dashboard isn't available, because the sandbox is unclaimed.
- Rovo on TALLY-14: click **Ask Rovo** → the **Rovo ▾** menu at the top of the chat → type `Payment` → choose **Payment Ops Copilot**. The chat header must say *Payment Ops Copilot*, not *Rovo*; otherwise it's the generic assistant and it can't see the payment.

## 0:00–0:25 — The problem
> Good day. I'm Abdurrahman, a backend engineer in Lagos; I build payment systems.
> Payment support tickets are where money gets lost twice. A customer says "I was charged twice". The agent refunds, and it turns out one charge was a retry that never captured, or there's an open chargeback and the customer gets paid twice. The truth is in the provider's webhooks, but they arrive duplicated and out of order.
> Payment Ops Copilot reads them for you, inside Jira Service Management, and makes every refund happen exactly once.

## 0:25–1:05 — Triage before anyone opens the ticket (live)
1. In the queue, create a ticket: "Customer says PAY-8080 charged twice" (a real Stripe test payment).
2. Open it. Within a few seconds: labels `double-charge`, `payment-ops`, and an internal note.
> I didn't click anything. The app found the payment, rebuilt it from Stripe's webhooks, and wrote this internal note: two checkouts for the same invoice, both captured, seconds apart. Safe next step: refund the duplicate. And it's internal, so the customer doesn't see it.

## 1:05–2:00 — The panel and an exactly-once refund on real Stripe
1. Open the panel. Point at: the **Stripe test mode** badge, the "What happened" summary, the lifecycle, each action's policy reason.
2. Click **Refund**. "Sent to Stripe as re_… (succeeded)."
3. Switch to Terminal and run `./show-refund.sh`: the refund is at Stripe, reason `duplicate`. Back to Jira, reload: the panel shows **Refunded**, and a new internal note says "Stripe confirmed the refund".
> The refund went to Stripe with our idempotency key. So a double click, or a retried network call, can't refund twice. Not in Jira, and not at Stripe. And the ticket heard back from Stripe on its own.

## 2:00–2:40 — Guardrails say no
1. TALLY-10 (stolen card, real Stripe decline): Retry is disabled. "Retrying a hard decline is never safe."
> Retrying a stolen card isn't just useless; it gets merchants flagged for card testing.
2. TALLY-13 (dispute, opened by Stripe's dispute test card): Refund is disabled. "Refunding now can pay the customer twice."

## 2:40–3:10 — The risk board
Open **Payment risk**.
> Every open payment ticket, most urgent first, with the money at stake. Two tickets about the same dispute count its money once.

## 3:10–3:55 — Rovo agent
1. On TALLY-14 (tab 5, a real Stripe double charge, not refunded), ask: "What happened to the payment on this ticket? Can you refund it?"
> It explains, quotes the policy, and sends me to the panel. The agent can't move money, by design. The LLM explains; tested code decides.
2. Ask: "Which open tickets have payment problems?" (it ranks the queue).
3. Ask: "Draft a reply to the customer." (a short reply with no internal jargon; point out it says the refund is on its way, not done, because the rules come from the payment's real state).

## 3:55–4:15 — How it's built and close
Show the repo README briefly.
> Forge triggers, a web trigger with Stripe signature verification, atomic idempotency in Forge KVS, and a core with 49 tests. Payment Ops Copilot: the facts from the webhooks, the policy in plain English, and refunds that happen once. Thanks for watching.

## If Stripe isn't connected
Use the built-in scenarios instead: TALLY-1 (double charge, refund is simulated), TALLY-3, TALLY-4, TALLY-5. For the live-triage moment, create "Customer wants a refund for PAY-1002".

## Reset before a retake
Say "reset" to Claude: it resolves the open PAY-8080 ticket and, if PAY-8080 was refunded, runs `~/Movies/codegeist/new-double-charge.sh` for a fresh PAY-8079/PAY-8080. The newest payment with a reference is the current one, so every take uses the same words.
Refunds happen once by design. For a second take of the refund, use TALLY-14. For more, run `stripe-seed.mjs` again for fresh payments. For the demo scenarios, ask Claude to reset the demo state.
