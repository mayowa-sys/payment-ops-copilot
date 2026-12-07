// Stripe webhook signature check (the "Stripe-Signature: t=...,v1=..." scheme).
// HMAC-SHA256 over `${t}.${rawBody}` with the endpoint's signing secret, compared
// in constant time, with a replay window on the timestamp.
import crypto from 'node:crypto';

export const TOLERANCE_SECONDS = 300;

export function parseSignatureHeader(header) {
  let t = null;
  const v1 = [];
  for (const part of String(header ?? '').split(',')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === 't') t = v;
    else if (k === 'v1') v1.push(v);
  }
  return { t, v1 };
}

export function computeSignature(rawBody, secret, t) {
  return crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`, 'utf8').digest('hex');
}

export function verifyStripeSignature(rawBody, header, secret, { nowSec = Math.floor(Date.now() / 1000), toleranceSec = TOLERANCE_SECONDS } = {}) {
  if (!secret) return { ok: false, reason: 'webhook signing secret is not configured' };
  const { t, v1 } = parseSignatureHeader(header);
  if (!t || v1.length === 0) return { ok: false, reason: 'missing or malformed Stripe-Signature header' };
  if (!/^\d+$/.test(t) || Math.abs(nowSec - Number(t)) > toleranceSec) {
    return { ok: false, reason: 'timestamp outside the replay window' };
  }
  const expected = Buffer.from(computeSignature(rawBody, secret, t), 'hex');
  const match = v1.some((s) => {
    const got = Buffer.from(s, 'hex');
    return got.length === expected.length && crypto.timingSafeEqual(got, expected);
  });
  return match ? { ok: true, t: Number(t) } : { ok: false, reason: 'signature does not match' };
}

/** Builds a valid header, for tests and local tooling. */
export function signatureHeader(rawBody, secret, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${computeSignature(rawBody, secret, t)}`;
}
