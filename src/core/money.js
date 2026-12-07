// Money formatting. Amounts in the core are in major units (15000 NGN, 49.00 USD).

// Stripe's zero-decimal currencies: their API amounts are already in major units.
export const ZERO_DECIMAL = new Set([
  'BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF',
]);

export const toMajor = (minor, currency) =>
  ZERO_DECIMAL.has(String(currency).toUpperCase()) ? Number(minor) : Math.round(Number(minor)) / 100;

export const toMinor = (major, currency) =>
  ZERO_DECIMAL.has(String(currency).toUpperCase()) ? Math.round(Number(major)) : Math.round(Number(major) * 100);

export function fmt(amount, currency) {
  const c = String(currency ?? '').toUpperCase();
  const digits = ZERO_DECIMAL.has(c) ? 0 : 2;
  const n = Number(amount ?? 0).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return c ? `${c} ${n}` : n;
}
