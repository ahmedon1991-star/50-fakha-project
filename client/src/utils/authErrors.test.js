import { authErrorMessage } from './authErrors';

test('uses the error code when Supabase sends one', () => {
  expect(authErrorMessage({ code: 'weak_password', message: 'x' }, 'f')).toMatch(/6 أحرف/);
});

test('recognises known English messages without a code', () => {
  expect(authErrorMessage({ message: 'Password should be at least 6 characters.' }, 'f')).toMatch(/6 أحرف/);
  expect(authErrorMessage({ message: 'Token has expired or is invalid' }, 'f')).toMatch(/رمز التأكيد/);
  expect(authErrorMessage({ message: 'Unsupported phone provider' }, 'f')).toMatch(/رقم الهاتف/);
  expect(authErrorMessage(new TypeError('Failed to fetch'), 'f')).toMatch(/الإنترنت/);
});

test('keeps Arabic messages and replaces unknown English ones', () => {
  expect(authErrorMessage(new Error('يرجى كتابة رقم هاتف صحيح'), 'f')).toBe('يرجى كتابة رقم هاتف صحيح');
  expect(authErrorMessage({ message: 'Something odd happened' }, 'رسالة احتياطية')).toBe('رسالة احتياطية');
  expect(authErrorMessage(null, 'رسالة احتياطية')).toBe('رسالة احتياطية');
});
