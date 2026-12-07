import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveReference } from '../src/core/service.js';

const ticket = 'CUSTOMER SAYS PAY-1002 CHARGED TWICE I PAID INVOICE INV-501 ONCE';

test('ticket reference wins over a related reference the model guessed', () => {
  assert.equal(resolveReference('PAY-1001', ticket), 'PAY-1002');
});

test('model reference is kept when it appears on the ticket', () => {
  assert.equal(resolveReference('pay-1002', ticket), 'PAY-1002');
});

test('model reference is used when the ticket has none', () => {
  assert.equal(resolveReference('PAY-3001', 'MY CARD WAS DECLINED'), 'PAY-3001');
});

test('ticket reference is used when the model passes nothing', () => {
  assert.equal(resolveReference('', ticket), 'PAY-1002');
});
