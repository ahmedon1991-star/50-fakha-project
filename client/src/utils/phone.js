import { toEnglishDigits } from './digits';

// Phone numbers are saved in international form, for example +249912345678.
// Customers may also type the local Sudanese form (0912345678) or start with
// 00; every form is turned into the international one. Returns null when the
// number is not valid.
export function normalizePhone(input) {
  const raw = toEnglishDigits(input).replace(/[\s\-().]/g, '');
  if (!raw) return null;

  let digits;
  if (raw.startsWith('+')) digits = raw.slice(1);
  else if (raw.startsWith('00')) digits = raw.slice(2);
  else if (/^0\d{9}$/.test(raw)) digits = '249' + raw.slice(1);
  else if (/^249\d{9}$/.test(raw)) digits = raw;
  else if (/^[19]\d{8}$/.test(raw)) digits = '249' + raw;
  else return null;

  // A common slip: +249 followed by the local 0 (+2490912345678)
  if (/^2490\d{9}$/.test(digits)) digits = '249' + digits.slice(4);

  if (!/^\d{8,15}$/.test(digits)) return null;
  if (digits.startsWith('249') && digits.length !== 12) return null;
  return '+' + digits;
}

export const PHONE_EXAMPLE = '0912345678 أو +249912345678';
