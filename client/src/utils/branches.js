// Branches. Dongola was the only shop before branches existed: everything
// made before then belongs to it, and app versions that do not know branches
// still order from it.
export const DONGOLA_ID = 'd0000000-0000-4000-8000-000000000001';

// Branch codes are 2 to 4 capital English letters (DG, KH, BH, KS); they
// start every order number of the branch (DG-12345678).
export function normalizeBranchCode(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
}

export function isValidBranchCode(code) {
  return /^[A-Z]{2,4}$/.test(code || '');
}

// Arabic message for an error from the branch functions and tables
export function branchErrorMessage(err, fallback = 'حدث خطأ، حاول مرة أخرى') {
  const message = String(err?.message || '');
  if (/[؀-ۿ]/.test(message)) return message;
  if (/duplicate key|unique/i.test(message)) return 'في فرع أو قسم بنفس الاسم أو الرمز';
  if (/row-level security|permission denied|42501/i.test(message) || err?.code === '42501') {
    return 'ما عندك صلاحية على الفرع ده';
  }
  if (/failed to fetch|network ?error|load failed|fetch failed/i.test(message)) {
    return 'تعذر الاتصال بالإنترنت، تأكد من الشبكة وحاول مرة أخرى';
  }
  return fallback;
}

// "الولاية الشمالية، دنقلا" style line for a branch address
export function branchAddressLine(branch) {
  if (!branch) return '';
  return [branch.country, branch.state, branch.city, branch.address]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .join('، ');
}
