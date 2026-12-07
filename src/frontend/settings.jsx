import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Code,
  Heading,
  Inline,
  Label,
  List,
  ListItem,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  Textfield,
  HelperMessage,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const EVENTS = 'payment_intent.created, payment_intent.succeeded, payment_intent.payment_failed, refund.created, refund.updated, refund.failed, charge.dispute.created, charge.dispute.closed';

function App() {
  const [s, setS] = useState(null);
  const [webhookSecret, setWebhookSecret] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = () => invoke('getSettings').then(setS).catch((e) => setMsg({ ok: false, text: String(e?.message ?? e) }));
  useEffect(() => {
    load();
  }, []);

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await invoke('saveSettings', { webhookSecret, apiKey });
      setMsg(r.ok ? { ok: true, text: 'Saved. Keys are stored encrypted and never shown again.' } : { ok: false, text: r.error });
      if (r.ok) {
        setWebhookSecret('');
        setApiKey('');
        await load();
      }
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    await invoke('clearSettings');
    setMsg({ ok: true, text: 'Stripe keys removed.' });
    await load();
  };

  if (!s) return <Spinner label="Loading settings" />;

  return (
    <Stack space="space.300">
      <Heading size="large">Payment Ops Copilot: connect Stripe (test mode)</Heading>
      <Text>
        Without Stripe the app runs on its six built-in demo scenarios. Connect a Stripe sandbox and the panel, the risk board, triage and the Rovo agent work on real test-mode payments, and Refund calls Stripe with an idempotency key.
      </Text>

      <Inline space="space.100">
        <Lozenge appearance={s.webhookSecretSet ? 'success' : 'default'}>{s.webhookSecretSet ? 'Webhooks connected' : 'Webhooks not connected'}</Lozenge>
        <Lozenge appearance={s.apiKeySet ? 'success' : 'default'}>{s.apiKeySet ? 'Refunds via Stripe on' : 'Refunds simulated'}</Lozenge>
      </Inline>

      <Stack space="space.100">
        <Heading size="small">1. Add a webhook endpoint in Stripe</Heading>
        <Text>In the Stripe Dashboard (test mode): Developers → Webhooks → Add endpoint. Use this URL:</Text>
        <Code>{s.webhookUrl}</Code>
        <Text>Select these events:</Text>
        <Code>{EVENTS}</Code>
      </Stack>

      <Stack space="space.100">
        <Heading size="small">2. Paste the keys</Heading>
        <Label labelFor="whsec">Webhook signing secret</Label>
        <Textfield id="whsec" type="password" value={webhookSecret} onChange={(e) => setWebhookSecret(e.target.value)} placeholder="whsec_…" />
        <HelperMessage>Shown on the endpoint's page in Stripe. Every webhook's signature is checked with it.</HelperMessage>
        <Label labelFor="sk">Secret or restricted key (test mode only, optional)</Label>
        <Textfield id="sk" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="sk_test_… or rk_test_…" />
        <HelperMessage>Needed only for Refund and Retry to call Stripe. A restricted key with write access to Refunds and PaymentIntents is enough. Live keys are refused.</HelperMessage>
        <Inline space="space.100">
          <Button appearance="primary" onClick={save} isDisabled={busy || (!webhookSecret && !apiKey)}>Save</Button>
          {s.webhookSecretSet || s.apiKeySet ? <Button appearance="subtle" onClick={clear}>Remove keys</Button> : null}
        </Inline>
      </Stack>

      {msg ? <SectionMessage appearance={msg.ok ? 'success' : 'error'}><Text>{msg.text}</Text></SectionMessage> : null}

      <Stack space="space.100">
        <Heading size="small">3. Use it</Heading>
        <List type="ordered">
          <ListItem>Put the PaymentIntent id (pi_…) or your own reference (metadata.reference, e.g. PAY-7101) in a ticket's summary or description.</ListItem>
          <ListItem>New tickets are triaged automatically: labels plus an internal note with what happened and the safe next step.</ListItem>
          <ListItem>When Stripe reports a refund or dispute, the matching open ticket gets an internal update.</ListItem>
        </List>
      </Stack>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
