import { toEnglishDigits, toArabicDigits } from './digits';
import { normalizePhone } from './phone';

test('Arabic and Persian digits become English digits', () => {
  expect(toEnglishDigits('٠١٢٣٤٥٦٧٨٩')).toBe('0123456789');
  expect(toEnglishDigits('۰۱۲۳۴۵۶۷۸۹')).toBe('0123456789');
  expect(toEnglishDigits('abc١٢٣')).toBe('abc123');
  expect(toEnglishDigits(null)).toBe('');
});

test('English digits become Arabic digits', () => {
  expect(toArabicDigits('pass123')).toBe('pass١٢٣');
});

test('phone numbers typed with Arabic digits are accepted', () => {
  expect(normalizePhone('٠٩١٢٣٤٥٦٧٨')).toBe('+249912345678');
  expect(normalizePhone('+٢٤٩٩١٢٣٤٥٦٧٨')).toBe('+249912345678');
});
