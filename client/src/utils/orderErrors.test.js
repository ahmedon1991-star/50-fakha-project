import { orderErrorMessage } from './orderErrors';

test('keeps the Arabic messages the database raises', () => {
  const msg = 'الصنف "مانجو" غير متوفر حالياً، يرجى حذفه من السلة';
  expect(orderErrorMessage({ message: msg })).toBe(msg);
});

test('explains a refused insert in Arabic', () => {
  expect(orderErrorMessage({ code: '42501', message: 'new row violates row-level security policy for table "orders"' }))
    .toMatch(/استقبال الطلبات/);
});

test('explains network and upload problems', () => {
  expect(orderErrorMessage(new TypeError('Failed to fetch'))).toMatch(/الإنترنت/);
  expect(orderErrorMessage({ message: 'The object exceeded the maximum allowed size' })).toMatch(/كبيرة/);
});

test('never shows unknown English text', () => {
  expect(orderErrorMessage({ message: 'duplicate key value' })).toBe('حدث خطأ أثناء إتمام الطلب، حاول مرة أخرى');
  expect(orderErrorMessage(undefined)).toBe('حدث خطأ أثناء إتمام الطلب، حاول مرة أخرى');
});

test('explains image upload problems to the admin', () => {
  const { imageUploadErrorMessage } = require('./orderErrors');
  expect(imageUploadErrorMessage({ message: 'The object exceeded the maximum allowed size' })).toMatch(/5 ميقا/);
  expect(imageUploadErrorMessage({ message: 'mime type text/html is not supported' })).toMatch(/نوع الملف/);
  expect(imageUploadErrorMessage({ message: 'weird' })).toBe('حدث خطأ أثناء رفع الصورة، حاول مرة أخرى');
});
