import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  DynamicTable,
  Heading,
  Inline,
  Lozenge,
  ProgressTracker,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  Textfield,
  Tooltip,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { ACTION_LABELS, EVENT_LABELS, fmt, pretty, stateAppearance, when } from './shared.js';

const tile = xcss({ backgroundColor: 'color.background.neutral', padding: 'space.150', borderRadius: 'border.radius.200', minWidth: '110px' });

function Stat({ label, value }) {
  return (
    <Box xcss={tile}>
      <Stack space="space.050">
        <Text size="small" color="color.text.subtle">{label}</Text>
        <Text><Strong>{value}</Strong></Text>
      </Stack>
    </Box>
  );
}

function Lifecycle({ history }) {
  const steps = ['created', ...history.map((h) => h.to)].filter((s, i, a) => i === 0 || s !== a[i - 1]);
  const items = steps.map((s, i) => ({
    id: `${i}-${s}`,
    label: pretty(s),
    percentageComplete: i < steps.length - 1 ? 100 : 0,
    status: i < steps.length - 1 ? 'visited' : 'current',
  }));
  return <ProgressTracker items={items} label="Payment lifecycle" />;
}

function App() {
  const [ctx, setCtx] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState(null);
  const [refundAmount, setRefundAmount] = useState('');

  const load = () =>
    invoke('getPaymentContext')
      .then((c) => {
        setCtx(c);
        if (c?.recommendation?.amount) setRefundAmount(String(c.recommendation.amount));
      })
      .catch((e) => setError(String(e?.message ?? e)));

  useEffect(() => {
    load();
  }, []);

  const run = async (action) => {
    setBusy(action);
    setResult(null);
    try {
      const amount = action === 'refund' ? Number(refundAmount) : undefined;
      const r = await invoke('executeAction', { reference: ctx.reference, action, amount });
      const text = r.replayed
        ? `Already done at ${when(r.at)}. Not repeated (exactly-once key ${r.key}).`
        : r.stripeObject
          ? `Sent to Stripe as ${r.stripeObject} (${r.stripeStatus}). The timeline updates when Stripe's webhook confirms it.`
          : `Done. ${r.reason}`;
      setResult({ ok: true, text });
      await load();
      if (r.stripeObject) setTimeout(load, 4000);
    } catch (e) {
      setResult({ ok: false, text: String(e?.message ?? e).replace(/^Error: /, '') });
    } finally {
      setBusy(null);
    }
  };

  if (error) return <SectionMessage appearance="error" title="Could not load the payment"><Text>{error}</Text></SectionMessage>;
  if (!ctx) return <Spinner label="Rebuilding the payment from its webhooks" />;
  if (!ctx.found) return <SectionMessage appearance="information"><Text>{ctx.reason ?? `No payment found for ${ctx.reference}.`}</Text></SectionMessage>;

  const { payment, recommendation, decisions, flags, siblings, invoice } = ctx;
  const cur = payment.currency;
  const others = siblings.filter((s) => s.reference !== payment.reference);

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Heading size="small">{payment.reference}</Heading>
        <Lozenge appearance={stateAppearance(payment.state)} isBold>{pretty(payment.state)}</Lozenge>
        {flags.map((f) => <Lozenge key={f} appearance="removed">{pretty(f)}</Lozenge>)}
        <Tooltip content={ctx.source === 'stripe' ? 'Rebuilt from signed Stripe test-mode webhooks' : 'Built-in demo scenario'}>
          <Lozenge appearance={ctx.source === 'stripe' ? 'new' : 'default'}>{ctx.source === 'stripe' ? 'Stripe test mode' : 'Demo data'}</Lozenge>
        </Tooltip>
      </Inline>

      <SectionMessage appearance="information" title="What happened">
        <Text>{ctx.summary}</Text>
      </SectionMessage>

      <Inline space="space.100" shouldWrap>
        <Stat label="Amount" value={fmt(payment.amount, cur)} />
        <Stat label="Captured" value={fmt(payment.captured, cur)} />
        <Stat label="Refunded" value={fmt(payment.refunded, cur)} />
        <Stat label="Attempts" value={String(payment.attempts)} />
        {invoice ? <Stat label={`Invoice ${invoice.id}`} value={pretty(invoice.status)} /> : null}
      </Inline>

      <Lifecycle history={payment.history} />

      <SectionMessage
        appearance={recommendation.action === 'none' ? 'success' : 'discovery'}
        title={`Safe next step: ${ACTION_LABELS[recommendation.action] ?? pretty(recommendation.action)}${recommendation.amount ? ` ${fmt(recommendation.amount, cur)}` : ''}`}
      >
        <Text>{recommendation.why}</Text>
      </SectionMessage>

      <Heading size="xsmall">Actions (checked against policy, run exactly once)</Heading>
      <Stack space="space.150">
        {decisions.map((d) => (
          <Stack key={d.action} space="space.050">
            <Inline space="space.100" alignBlock="center">
              <Button
                appearance={d.action === recommendation.action ? 'primary' : 'default'}
                isDisabled={!d.allowed || busy !== null}
                onClick={() => run(d.action)}
              >
                {busy === d.action ? 'Working…' : ACTION_LABELS[d.action] ?? d.action}
              </Button>
              {d.action === 'refund' && d.allowed ? (
                <Textfield name="amount" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} width={120} />
              ) : null}
            </Inline>
            <Text size="small" color={d.allowed ? 'color.text.success' : 'color.text.subtlest'}>
              {d.allowed ? 'Allowed: ' : 'Blocked: '}{d.reason}
            </Text>
          </Stack>
        ))}
      </Stack>
      {result ? (
        <SectionMessage appearance={result.ok ? 'success' : 'error'}>
          <Text>{result.text}</Text>
        </SectionMessage>
      ) : null}

      <Heading size="xsmall">Timeline (rebuilt from webhooks)</Heading>
      <DynamicTable
        head={{ cells: [{ key: 'at', content: 'When (UTC)' }, { key: 'event', content: 'Event' }, { key: 'to', content: 'State' }] }}
        rows={payment.history.map((h) => ({
          key: h.eventId,
          cells: [
            { key: 'at', content: when(h.at) },
            { key: 'event', content: EVENT_LABELS[h.event] ?? h.event },
            { key: 'to', content: `${pretty(h.from)} → ${pretty(h.to)}` },
          ],
        }))}
      />
      {payment.duplicateEvents.length ? <Text size="small">Ignored {payment.duplicateEvents.length} duplicate webhook(s).</Text> : null}
      {payment.anomalies.map((a, i) => (
        <SectionMessage key={i} appearance="warning"><Text>{a.detail}</Text></SectionMessage>
      ))}
      {others.length ? (
        <Text size="small">
          Other payments for this invoice: {others.map((s) => `${s.reference} (${pretty(s.state)}, captured ${fmt(s.captured, cur)})`).join(', ')}
        </Text>
      ) : null}
      {!ctx.triaged ? (
        <Inline>
          <Button appearance="subtle" onClick={() => invoke('triageThisTicket').then(() => load())}>Add triage note and labels</Button>
        </Inline>
      ) : null}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
