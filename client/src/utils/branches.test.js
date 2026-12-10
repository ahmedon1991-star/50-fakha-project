import { normalizeBranchCode, isValidBranchCode, branchErrorMessage, branchAddressLine } from './branches';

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
