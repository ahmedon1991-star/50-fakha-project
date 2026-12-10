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
