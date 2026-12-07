# Payment Ops Copilot

**Payment support for Jira Service Management that can't refund twice.**

"I was charged twice." "My payment failed." These tickets are where support teams lose money: refunding a "double charge" that was really a failed retry, retrying a stolen card, refunding during an open chargeback. The facts are in the payment provider's webhooks, but those arrive duplicated and out of order, and nobody reads them on a ticket.

Payment Ops Copilot rebuilds what really happened from the webhooks, tells the agent the safe next step in plain English, and makes every money-moving action run exactly once, from the button all the way to Stripe.

![Payment Ops Copilot](docs/assets/cover.png)

## What it does

| | |
|---|---|
| **Auto-triage** | The moment a ticket is created, the app finds the payment (PAY-1234 or a Stripe `pi_…` id), labels the ticket (`double-charge`, `dispute`, `hard-decline`, `invoice-out-of-sync`…) and adds an internal note: what happened, the safe next step, and what policy blocks. |
| **Issue panel** | A plain-English summary, the payment lifecycle, money captured/refunded, and each action allowed or blocked with the policy reason. |
| **Exactly-once actions** | Refund, retry, mark invoice paid, escalate. Each claims an idempotency key atomically in Forge KVS (`FAIL_IF_EXISTS`), so two simultaneous clicks can't both run. The same key is sent to Stripe as `Idempotency-Key`. |
| **Real Stripe (test mode)** | A Forge web trigger receives Stripe webhooks, verifies their signatures (HMAC-SHA256, constant-time, 5-minute replay window) and refuses live-mode events. Refund calls Stripe's API; Stripe's webhook then confirms it on the ticket, once per fact. Verified against a real Stripe sandbox. |
| **Closed loop** | When Stripe reports a refund or a dispute, every open ticket about that payment gets an internal update. |
| **Payment risk board** | One page listing every open payment ticket, most urgent first, with the money at stake (each payment counted once). |
| **Rovo agent** | Explains a ticket's payment, finds problem tickets across the queue, drafts a customer reply, and adds summary notes. It **cannot move money**: people click the panel's buttons, which re-check policy. |
| **Internal by default** | In JSM, comments added through the API are public to the customer. Every comment this app writes is marked internal. |

Without Stripe, everything runs on six built-in demo scenarios, so the app works the moment it's installed.

## How it's built

![Architecture](docs/assets/architecture.png)

```
src/core/            Forge-independent, fully tested
  payment.js         state machine + webhook replay (dedupe, ordering, anomalies)
  policy.js          guardrails + recommendation
  service.js         context building; exactly-once executeAction (claim → perform → release on failure)
  narrative.js       plain-English summary, triage labels, board ranking
  money.js           minor/major units, zero-decimal currencies, formatting
  mockProvider.js    six demo scenarios
src/stripe/
  signature.js       Stripe-Signature verification
  normalize.js       Stripe events → provider-neutral events (ids from Stripe objects, so restated facts dedupe)
  store.js           per-delivery storage in Forge KVS (no read-modify-write races)
  api.js             refund / retry with Idempotency-Key; refuses live-mode objects
src/webhook.js       web trigger: verify → store → update matching tickets
src/triage.js        avi:jira:created:issue trigger
src/index.js         resolvers: panel, board, admin settings (settings refused outside the admin page)
src/actions.js       Rovo actions
src/frontend/        panel, risk board, settings (UI Kit)
scripts/
  stripe-seed.mjs    creates real Stripe test-mode payments for each scenario
  simulate-stripe.mjs sends signed Stripe-format events (no Stripe account needed)
```

The core has no Forge dependency: 49 tests with `node --test`, covering concurrent clicks, newline-stripped webhook bodies, Stripe's one-second clock, failed provider calls, customer-reply rules, signature tampering and replay, Stripe event mapping, out-of-order disputes and the board's arithmetic.

```bash
npm test
```

## Demo scenarios (built in)
| Ref | Scenario | Safe next step |
|---|---|---|
| PAY-1002 | Two checkouts both succeeded for INV-501 | Refund (double charge) |
| PAY-2001 | Insufficient funds | Retry after backoff |
| PAY-3001 | Stolen card | Retry blocked; escalate |
| PAY-4001 | Open dispute | Refund blocked; respond to the dispute |
| PAY-5001 | Provider paid, invoice still "open" | Mark invoice paid |
| PAY-6001 | Duplicated and out-of-order webhooks | Nothing: resolves to one clean success |

## Connect Stripe (test mode, optional)
1. Jira settings → Apps → **Payment Ops Copilot**. Copy the webhook URL.
2. In Stripe (test mode): Developers → Webhooks → Add endpoint, with that URL and the events listed on the settings page.
3. Paste the endpoint's signing secret (`whsec_…`) and, for real refunds, a test key (`sk_test_…` or a restricted `rk_test_…` / `rkcs_test_…`). Live keys are refused. Keys are stored as encrypted Forge secrets.
4. Create real test payments for every scenario:
   ```bash
   read -s STRIPE_API_KEY && export STRIPE_API_KEY && node scripts/stripe-seed.mjs
   ```
5. Create tickets with the printed references. They're triaged automatically.

## Install
Use the installation link on the Devpost page, or deploy it yourself (Node 22, `forge register`, `forge deploy`, `forge install`).

## Privacy
See [PRIVACY.md](PRIVACY.md). The app stores no personal data. It talks only to Atlassian and, if you connect it, Stripe's test-mode API.

## Built for Codegeist 2026
Apps for Specialized Industries (finance), and the Best Rovo Agent bonus.
