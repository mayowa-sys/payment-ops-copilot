// Atlassian Document Format helpers for audit comments.

const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

export function auditComment(record) {
  const lines = [
    `Payment Ops Copilot: ${record.action}${record.amount ? ` (${record.amount})` : ''} on ${record.reference}`,
    `Reason: ${record.reason}`,
    `By: ${record.actor} at ${record.at}`,
  ];
  if (record.simulated) lines.push('Simulated against the demo provider: no real money moved.');
  return { type: 'doc', version: 1, content: lines.map(para) };
}

export function recommendationComment(ctx) {
  const r = ctx.recommendation;
  return {
    type: 'doc',
    version: 1,
    content: [
      para(`Payment Ops Copilot recommendation for ${ctx.reference}: ${r.action}${r.amount ? ` (${r.amount})` : ''}`),
      para(`Why: ${r.why}`),
      para(`State: ${ctx.payment.state}. Captured ${ctx.payment.captured}, refunded ${ctx.payment.refunded}. Flags: ${ctx.flags.join(', ') || 'none'}.`),
    ],
  };
}
