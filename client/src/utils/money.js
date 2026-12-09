// Prices in Sudanese pounds with a comma between thousands: 20000 → "20,000".
// English digits, as everywhere else in the app; up to two decimals when a
// price has them (2407.5 → "2,407.5").
export function formatMoney(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}
