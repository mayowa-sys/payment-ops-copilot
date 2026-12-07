import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockProvider } from '../src/core/mockProvider.js';
import { buildContext, executeAction, memoryStore } from '../src/core/service.js';
import { emptyEffects, effectsFor, mergeEffects, providerOverrides } from '../src/core/effects.js';

test('after a simulated refund the double charge is resolved and refund is no longer offered', async () => {
  const base = createMockProvider();
  const store = memoryStore();
  const record = await executeAction(base, store, { reference: 'PAY-1002', action: 'refund', amount: 15000, actor: 'Agent' });
  const effects = mergeEffects(emptyEffects(), effectsFor(record, buildContext(base, 'PAY-1002')));
  const after = buildContext(createMockProvider(providerOverrides(base, effects)), 'PAY-1002');
  assert.equal(after.payment.state, 'refunded');
  assert.equal(after.payment.refunded, 15000);
  assert.ok(!after.flags.includes('double_charge'));
  assert.equal(after.decisions.find((d) => d.action === 'refund').allowed, false);
});

test('merging the same effects twice does not duplicate events', () => {
  const rec = { reference: 'PAY-1002', action: 'refund', amount: 15000, at: '2026-12-07T10:00:00Z' };
  const once = mergeEffects(emptyEffects(), effectsFor(rec));
  const twice = mergeEffects(once, effectsFor(rec));
  assert.equal(twice.events['PAY-1002'].length, 2);
});

test('marking the invoice paid syncs PAY-5001', () => {
  const base = createMockProvider();
  const ctx = buildContext(base, 'PAY-5001');
  const effects = effectsFor({ reference: 'PAY-5001', action: 'mark_invoice_paid', at: '2026-12-07T10:00:00Z' }, ctx);
  const after = buildContext(createMockProvider(providerOverrides(base, effects)), 'PAY-5001');
  assert.equal(after.invoice.status, 'paid');
});
