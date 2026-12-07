import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  DonutChart,
  DynamicTable,
  EmptyState,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { ACTION_LABELS, fmt, pretty, stateAppearance } from './shared.js';

const tile = xcss({ backgroundColor: 'color.background.neutral', padding: 'space.200', borderRadius: 'border.radius.200', minWidth: '180px' });

const ISSUE_APPEARANCE = {
  'Double charge': 'removed',
  'Open dispute': 'removed',
  'Invoice out of sync': 'moved',
  'Webhook anomaly': 'moved',
  'Hard decline': 'default',
  'Soft decline': 'inprogress',
  'No action needed': 'success',
};

function Stat({ label, value }) {
  return (
    <Box xcss={tile}>
      <Stack space="space.050">
        <Text size="small" color="color.text.subtle">{label}</Text>
        <Heading size="medium">{value}</Heading>
      </Stack>
    </Box>
  );
}

function App() {
  const [board, setBoard] = useState(null);
  const [error, setError] = useState(null);
  const load = () => {
    setBoard(null);
    invoke('getBoard').then(setBoard).catch((e) => setError(String(e?.message ?? e)));
  };
  useEffect(load, []);

  if (error) return <SectionMessage appearance="error" title="Could not load the board"><Text>{error}</Text></SectionMessage>;
  if (!board) return <Spinner label="Checking open payment tickets" />;
  if (!board.tickets.length) {
    return <EmptyState header="No open payment tickets" description="Tickets that mention a payment reference (PAY-1234 or a Stripe pi_… id) appear here." />;
  }

  const stake = Object.entries(board.atStake).map(([c, n]) => fmt(n, c)).join(' + ') || 'None';
  const counts = Object.entries(
    board.tickets.reduce((acc, t) => ({ ...acc, [t.issue]: (acc[t.issue] ?? 0) + 1 }), {}),
  ).map(([issue, count]) => ({ issue, count }));

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="center">
        <Stack space="space.050">
          <Text color="color.text.subtle">Open tickets that mention a payment, most urgent first. Rebuilt from the provider's webhooks every time you load this page.</Text>
        </Stack>
        <Button onClick={load}>Refresh</Button>
      </Inline>

      <Inline space="space.200" shouldWrap alignBlock="start">
        <Stack space="space.200">
          <Stat label="Tickets needing action" value={String(board.needsAction)} />
          <Stat label="Money at stake" value={stake} />
          <Stat label="Payment tickets open" value={String(board.tickets.length)} />
        </Stack>
        <DonutChart data={counts} colorAccessor="issue" valueAccessor="count" labelAccessor="issue" title="Open payment tickets by problem" height={320} width={480} />
      </Inline>

      <DynamicTable
        head={{
          cells: [
            { key: 'ticket', content: 'Ticket' },
            { key: 'problem', content: 'Problem' },
            { key: 'payment', content: 'Payment' },
            { key: 'next', content: 'Safe next step' },
            { key: 'stake', content: 'At stake' },
          ],
        }}
        rows={board.tickets.map((t) => ({
          key: t.issueKey,
          cells: [
            { key: 'ticket', content: <Stack space="space.025"><Link href={`/browse/${t.issueKey}`}>{t.issueKey}</Link><Text size="small">{t.summary}</Text></Stack> },
            { key: 'problem', content: <Lozenge appearance={ISSUE_APPEARANCE[t.issue] ?? 'default'}>{t.issue}</Lozenge> },
            {
              key: 'payment',
              content: (
                <Stack space="space.025">
                  <Text><Strong>{t.reference}</Strong></Text>
                  <Inline space="space.050">
                    <Lozenge appearance={stateAppearance(t.state)}>{pretty(t.state)}</Lozenge>
                    {t.source === 'stripe' ? <Lozenge appearance="new">Stripe</Lozenge> : null}
                  </Inline>
                </Stack>
              ),
            },
            { key: 'next', content: <Stack space="space.025"><Text><Strong>{ACTION_LABELS[t.recommendation] ?? pretty(t.recommendation)}</Strong></Text><Text size="small">{t.why}</Text></Stack> },
            { key: 'stake', content: t.atStake ? fmt(t.atStake, t.currency) : '—' },
          ],
        }))}
      />
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
