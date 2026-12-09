import { formatMoney } from './money';

test('puts a comma between thousands', () => {
  expect(formatMoney(20000)).toBe('20,000');
  expect(formatMoney('1500000')).toBe('1,500,000');
  expect(formatMoney(950)).toBe('950');
});

test('keeps up to two decimals and handles bad values', () => {
  expect(formatMoney(2407.5)).toBe('2,407.5');
  expect(formatMoney(-3000)).toBe('-3,000');
  expect(formatMoney(null)).toBe('0');
  expect(formatMoney(undefined)).toBe('0');
  expect(formatMoney('abc')).toBe('0');
});
