import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  DynamicTable,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const ACTION_LABELS = {
  retry_charge: 'Retry charge',
  refund: 'Refund',
  mark_invoice_paid: 'Mark invoice paid',
  escalate: 'Escalate',
};

const stateAppearance = (s) =>
  ({ succeeded: 'success', refunded: 'removed', failed_hard: 'removed', failed_soft: 'moved', disputed: 'moved' })[s] ??
  'default';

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
      setResult({ ok: true, text: r.replayed ? `Already done earlier (${r.at}). Not repeated.` : `Done: ${r.reason}` });
      await load();
    } catch (e) {
      setResult({ ok: false, text: String(e?.message ?? e) });
    } finally {
      setBusy(null);
    }
  };

  if (error) return <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>;
  if (!ctx) return <Spinner label="Loading payment" />;
  if (!ctx.found) return <SectionMessage appearance="information"><Text>{ctx.reason ?? `No payment found for ${ctx.reference}.`}</Text></SectionMessage>;

  const { payment, recommendation, decisions, flags, siblings, invoice } = ctx;

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center">
        <Heading size="small">{payment.reference}</Heading>
        <Lozenge appearance={stateAppearance(payment.state)}>{payment.state}</Lozenge>
        {flags.map((f) => (
          <Lozenge key={f} appearance="removed" isBold>{f.replace(/_/g, ' ')}</Lozenge>
        ))}
      </Inline>
      <Text>
        {payment.currency} {payment.amount} · captured {payment.captured} · refunded {payment.refunded} · attempts {payment.attempts}
        {invoice ? ` · invoice ${invoice.id} is "${invoice.status}"` : ''}
      </Text>

      <SectionMessage appearance="discovery" title={`Recommended: ${recommendation.action.replace(/_/g, ' ')}${recommendation.amount ? ` (${recommendation.amount})` : ''}`}>
        <Text>{recommendation.why}</Text>
      </SectionMessage>

      <Heading size="xsmall">Actions</Heading>
      <Stack space="space.100">
        {decisions.map((d) => (
          <Box key={d.action}>
            <Inline space="space.100" alignBlock="center">
              <Button
                appearance={d.action === recommendation.action ? 'primary' : 'default'}
                isDisabled={!d.allowed || busy !== null}
                onClick={() => run(d.action)}
              >
                {ACTION_LABELS[d.action] ?? d.action}
              </Button>
              {d.action === 'refund' && d.allowed ? (
                <Textfield name="amount" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} width={120} />
              ) : null}
            </Inline>
            <Text>{d.allowed ? '✓ ' : '✗ '}{d.reason}</Text>
          </Box>
        ))}
      </Stack>
      {result ? <SectionMessage appearance={result.ok ? 'success' : 'error'}><Text>{result.text}</Text></SectionMessage> : null}

      <Heading size="xsmall">Timeline</Heading>
      <DynamicTable
        head={{ cells: [{ key: 'at', content: 'When' }, { key: 'event', content: 'Event' }, { key: 'to', content: 'State' }] }}
        rows={payment.history.map((h) => ({
          key: h.eventId,
          cells: [
            { key: 'at', content: h.at.replace('T', ' ').replace('Z', '') },
            { key: 'event', content: h.event },
            { key: 'to', content: `${h.from} → ${h.to}` },
          ],
        }))}
      />
      {payment.duplicateEvents.length ? <Text>Ignored {payment.duplicateEvents.length} duplicate webhook(s).</Text> : null}
      {payment.anomalies.map((a, i) => (
        <SectionMessage key={i} appearance="warning"><Text>{a.detail}</Text></SectionMessage>
      ))}
      {siblings.length > 1 ? (
        <Text>Other payments for this invoice: {siblings.filter((s) => s.reference !== payment.reference).map((s) => `${s.reference} (${s.state}, captured ${s.captured})`).join(', ')}</Text>
      ) : null}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
