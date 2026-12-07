# Testing instructions for judges

Paste this into Devpost's testing-instructions field.

---

**Requirements:** a Jira site with Jira Service Management and Rovo enabled.

**Install:** use the installation link and pick your site. It works straight away without Stripe, using six built-in payment scenarios.

**Try it in 2 minutes (no Stripe needed):**
1. In any JSM space, create a ticket with the summary `Customer says PAY-1002 charged twice`.
2. Wait a few seconds and reload the page. The ticket gets the labels `double-charge` and `payment-ops`, plus an internal note explaining what happened.
3. Open the panel: click the **Payment Ops Copilot** icon (a card) in the row of icons under the ticket title. The first load takes about 10 seconds. Click **Refund**. The payment moves to Refunded and the Refund button greys out, with the reason shown, because a refund can only run once. (Refunds on demo data are simulated.)
4. Create tickets for the other scenarios and look at what the panel allows and blocks:
   - `PAY-2001`: insufficient funds (retry allowed after a wait)
   - `PAY-3001`: stolen card (retry blocked)
   - `PAY-4001`: open dispute (refund blocked)
   - `PAY-5001`: paid, but the invoice is still open (mark the invoice paid)
   - `PAY-6001`: duplicated, out-of-order webhooks that resolve to one clean payment
5. Open **Apps → Payment risk** in Jira's left menu to see every open payment ticket ranked by urgency.
6. Open **Ask Rovo**, switch the agent to **Payment Ops Copilot** using the menu at the top of the chat, and ask "What happened to the payment on this ticket?" or "Which open tickets have payment problems?"

**Optional: real Stripe (test mode).**
1. Go to Jira settings → Apps → Payment Ops Copilot and copy the webhook URL.
2. In your Stripe test-mode dashboard, add a webhook endpoint with that URL and the events listed on the settings page.
3. Paste the endpoint's signing secret and a test secret key (`sk_test_…`) on the settings page. Live keys are refused.
4. Run `node scripts/stripe-seed.mjs` from the repo. It creates real test payments, and you can make tickets with the references it prints.

Every comment the app writes is internal, so customers never see it.
