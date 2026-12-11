import { branchTitle, normalizeBranchCode, isValidBranchCode, branchErrorMessage, branchAddressLine } from './branches';
import { formatHour, branchHoursLine, minutesWaiting } from './branches';

test('branch codes are 2 to 4 capital English letters', () => {
  expect(normalizeBranchCode('kh-1')).toBe('KH');
  expect(normalizeBranchCode('bahri')).toBe('BAHR');
  expect(isValidBranchCode('KH')).toBe(true);
  expect(isValidBranchCode('K')).toBe(false);
  expect(isValidBranchCode('خر')).toBe(false);
});

test('branch errors are shown in Arabic', () => {
  expect(branchErrorMessage({ message: 'هذه العملية للمالك فقط' })).toBe('هذه العملية للمالك فقط');
  expect(branchErrorMessage({ message: 'new row violates row-level security policy' })).toBe('ما عندك صلاحية على الفرع ده');
  expect(branchErrorMessage({ message: 'duplicate key value violates unique constraint' })).toMatch(/بنفس الاسم/);
  expect(branchErrorMessage({ message: 'boom' }, 'تعذر الحفظ')).toBe('تعذر الحفظ');
});

test('address line skips empty parts', () => {
  expect(branchAddressLine({ country: 'السودان', state: 'الولاية الشمالية', city: 'دنقلا', address: '' }))
    .toBe('السودان، الولاية الشمالية، دنقلا');
  expect(branchAddressLine(null)).toBe('');
});

test('nearest branch by location', () => {
  const { nearestBranch, formatKm, distanceKm } = require('./branches');
  const dongola = { id: 'dg', name: 'دنقلا', lat: 19.1781, lng: 30.4749 };
  const khartoum = { id: 'kh', name: 'الخرطوم', lat: 15.5007, lng: 32.5599 };
  const noPlace = { id: 'x', name: 'بدون موقع' };
  const near = nearestBranch([dongola, khartoum, noPlace], 15.6, 32.53);
  expect(near.branch.id).toBe('kh');
  expect(near.km).toBeGreaterThan(5);
  expect(near.km).toBeLessThan(20);
  expect(nearestBranch([noPlace], 1, 1)).toBeNull();
  expect(Math.round(distanceKm(19.1781, 30.4749, 15.5007, 32.5599))).toBeGreaterThan(400);
  expect(formatKm(0.34)).toBe('300 متر');
  expect(formatKm(3.04)).toBe('3.0 كم');
  expect(formatKm(42.6)).toBe('43 كم');
});

test('formats working hours in Arabic 12-hour time', () => {
  expect(formatHour('07:30:00')).toBe('7:30 ص');
  expect(formatHour('19:05')).toBe('7:05 م');
  expect(formatHour('00:00')).toBe('12:00 ص');
  expect(formatHour('12:15')).toBe('12:15 م');
  expect(formatHour('')).toBe('');
  expect(branchHoursLine({ auto_hours_enabled: true, open_time: '08:00:00', close_time: '23:00:00' }))
    .toBe('مواعيد استقبال الطلبات: من 8:00 ص إلى 11:00 م');
  expect(branchHoursLine({ auto_hours_enabled: false, open_time: '08:00', close_time: '23:00' })).toBe('');
});

test('counts the minutes an order has waited', () => {
  const now = Date.parse('2026-12-10T10:00:00Z');
  expect(minutesWaiting('2026-12-10T09:47:30Z', now)).toBe(12);
  expect(minutesWaiting('bad', now)).toBe(0);
});

test('branchTitle adds فرع once', () => {
  expect(branchTitle('دنقلا')).toBe('فرع دنقلا');
  expect(branchTitle('فرع الخرطوم شارع 60')).toBe('فرع الخرطوم شارع 60');
  expect(branchTitle('  فرع  ')).toBe('فرع');
  expect(branchTitle('فرعون')).toBe('فرع فرعون');
  expect(branchTitle('')).toBe('الفرع');
  expect(branchTitle(null)).toBe('الفرع');
});
