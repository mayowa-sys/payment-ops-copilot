# Demo video script (target 3:30, hard limit 5:00)

Record at 1440×900, browser zoom 110%. Before recording, reset the demo state (see "Reset" at the end).
Upload to YouTube as **Public** or **Unlisted**, then paste the link into Devpost.

## 0:00–0:25 — The problem (face cam or slide)
> Good day. I'm Abdurrahman, a backend engineer in Lagos. I build payment systems.
> Payment support tickets are where money gets lost twice. A customer says "I was charged twice". The agent sees two charges, clicks refund, and it turns out one was a retry that never captured, or the invoice was already settled, or there's an open dispute and the refund doubles the loss.
> The facts are in the provider's webhooks, but those arrive duplicated and out of order. Payment Ops Copilot rebuilds the truth from them, right inside the Jira ticket.

## 0:25–1:30 — Scenario 1: real double charge (TALLY-1 / PAY-1002)
1. Open TALLY-1 "Customer says PAY-1002 charged twice" (demo site one-atlas-cbqo, Tally Customer Service). Open the panel from the apps icon.
2. Point at: state `succeeded`, the **double charge** flag, the sibling payment for INV-501, the timeline.
> Two checkouts for the same invoice both captured 15,000. The panel replays every webhook, ignores duplicates, and flags the double charge.
3. Point at the recommendation: "Refund 15000", and the policy reason under each button.
4. Click **Refund**. Show the success message, the state moving to `refunded`, and the audit comment ("By: … Simulated against the demo provider").
5. Click **Refund** again (or explain): 
> Every action runs through an idempotency key. A double click or a retried request is answered with "Already done earlier. Not repeated."

## 1:30–2:15 — Scenario 2: guardrails say no (TALLY-3 / PAY-3001, TALLY-4 / PAY-4001)
1. TALLY-3: hard decline, `stolen_card`. Retry button is disabled.
> Retrying a stolen-card decline isn't just useless, it gets merchants flagged. The panel blocks it and tells the agent why: escalate and ask for a new payment method.
2. TALLY-4: open dispute. Refund is disabled.
> Refunding during an open chargeback pays the customer twice. Blocked, with the reason.

## 2:15–2:45 — Scenario 3: the invoice is wrong, not the payment (TALLY-5 / PAY-5001)
> The provider says paid, the invoice still says open. Charging again would be a double charge. The safe action is to mark the invoice paid.
Click **Mark invoice paid**, show the invoice status change.

(Optional, 10 s) TALLY-6 / PAY-6001: "Duplicated and out-of-order webhooks resolve to one clean success. Ignored 2 duplicate webhooks."

## 2:45–3:40 — Rovo agent
1. Open Rovo chat on the ticket, pick **Payment Ops Copilot**, ask: "What happened to the payment on this ticket?"
2. Show it calling **Get payment timeline** and **Get support policy**, then explaining with amounts and timestamps.
3. Ask: "Can you refund it?" (it says yes per policy, and points you to the panel)
> The agent can't move money, by design. It reads and explains. The person clicks the button, and the button re-checks the policy. An LLM shouldn't be the last check before a refund.
4. Ask: "Add a summary comment." Rovo shows a "Please review" card; click Confirm selected, then show the comment on the ticket.

## 3:40–4:10 — How it's built (slide or the repo)
- Forge: Jira issue panel (UI Kit), Rovo agent with 3 actions, Forge KVS for idempotency and audit.
- Core is plain JavaScript with no Forge dependency: a payment state machine, webhook replay with dedupe and ordering, and a policy engine. 22 tests.
- The provider is a mock with six scenarios. A real adapter (Stripe, Paystack, Nomba) plugs in behind the same interface.

## 4:10–4:30 — Close
> Payment Ops Copilot: the facts from the webhooks, the policy in plain English, and actions that can't happen twice. Thanks for watching.

## Reset before recording
Bump the KVS keys so the demo starts clean (`exec:v2` → `exec:v3` in `src/core/service.js`, `effects:v1` → `effects:v2` in `src/core/effects.js`), deploy, and delete the old comments on TALLY-1 and TALLY-5.
