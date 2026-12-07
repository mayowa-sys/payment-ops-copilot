// Creates real Stripe test-mode payments for each support scenario. Stripe then sends
// the webhooks to the app, exactly as it would for a real merchant.
//
// Run it with your test key read from the terminal (not saved in shell history):
//   read -s STRIPE_API_KEY && export STRIPE_API_KEY && node scripts/stripe-seed.mjs
//
// It refuses live keys. Test payment methods come from Stripe's docs (pm_card_*).
const key = process.env.STRIPE_API_KEY ?? '';
if (!/^(sk|rk[a-z]*)_test_/.test(key)) {
  console.error('STRIPE_API_KEY must be a test-mode key (sk_test_… or rk_test_…).');
  process.exit(1);
}

const run = String(Date.now()).slice(-4); // digits only: references look like PAY-71xxxx
const ref = (n) => `PAY-${n}`;

async function stripe(path, form) {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': '2024-06-20' },
    body: new URLSearchParams(form).toString(),
  });
  return { status: res.status, json: await res.json() };
}

async function pay(reference, invoice, paymentMethod, extra = {}) {
  const { status, json } = await stripe('payment_intents', {
    amount: '4900',
    currency: 'usd',
    confirm: 'true',
    payment_method: paymentMethod,
    'automatic_payment_methods[enabled]': 'true',
    'automatic_payment_methods[allow_redirects]': 'never',
    'metadata[reference]': reference,
    'metadata[invoice]': invoice,
    ...extra,
  });
  const pi = json.id ?? json.error?.payment_intent?.id;
  const outcome = json.status ?? `${json.error?.code}${json.error?.decline_code ? ` (${json.error.decline_code})` : ''}`;
  console.log(`${reference.padEnd(9)} ${invoice.padEnd(9)} ${pi ?? '-'}  ${status} ${outcome}`);
  return pi;
}

console.log(`Seeding run ${run} (references below go in your Jira tickets)\n`);
const n = (base) => `${base}${run}`;
// 1. Double charge: the customer clicked Pay twice; both succeeded.
await pay(ref(n('71')), `INV-${n('71')}`, 'pm_card_visa');
await pay(ref(n('72')), `INV-${n('71')}`, 'pm_card_visa');
// 2. Soft decline: insufficient funds (retryable after backoff).
await pay(ref(n('73')), `INV-${n('73')}`, 'pm_card_chargeDeclinedInsufficientFunds');
// 3. Hard decline: stolen card (never retry).
await pay(ref(n('74')), `INV-${n('74')}`, 'pm_card_chargeDeclinedStolenCard');
// 4. Dispute: succeeds, then Stripe opens a dispute a few seconds later.
await pay(ref(n('75')), `INV-${n('75')}`, 'pm_card_createDispute');
// 5. Paid at Stripe, but the merchant's billing system missed it.
await pay(ref(n('76')), `INV-${n('76')}`, 'pm_card_visa', { 'metadata[billing_status]': 'open' });

console.log('\nCreate a Jira ticket per scenario with its PAY-… reference in the summary, e.g.');
console.log(`  "Customer says ${ref(n('72'))} charged twice"`);
