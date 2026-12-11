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

// Straight-line distance in km between two points (haversine)
export function distanceKm(aLat, aLng, bLat, bLng) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// The branch closest to a point, among branches with a saved location.
// Returns { branch, km } or null.
export function nearestBranch(branches, lat, lng) {
  let best = null;
  (branches || []).forEach((b) => {
    if (b.lat == null || b.lng == null) return;
    const km = distanceKm(lat, lng, Number(b.lat), Number(b.lng));
    if (!best || km < best.km) best = { branch: b, km };
  });
  return best;
}

export function formatKm(km) {
  if (km < 1) return `${Math.max(100, Math.round(km * 10) * 100)} متر`;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} كم`;
}

// The browser or app location, as a promise of { lat, lng }
export function currentPosition(options = {}) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('unsupported'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      reject,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000, ...options }
    );
  });
}

// Saved menu of a branch on this device ("products" or "categories"), so the
// menu shows at once and offline. Without a branch id: the device's branch.
export function menuCacheKey(kind, branchId) {
  let id = branchId;
  if (id === undefined) {
    try { id = localStorage.getItem('fakha_branch_id') || ''; } catch { id = ''; }
  }
  return `cached_${kind}_${id || 'none'}`;
}

// "07:30:00" or "07:30" -> "7:30 ص" / "19:30" -> "7:30 م"
export function formatHour(value) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(value || ''));
  if (!m) return '';
  const h = Number(m[1]);
  const suffix = h < 12 ? 'ص' : 'م';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m[2]} ${suffix}`;
}

// Working hours line for a branch with automatic hours, else ''
export function branchHoursLine(branch) {
  if (!branch?.auto_hours_enabled || !branch.open_time || !branch.close_time) return '';
  return `مواعيد استقبال الطلبات: من ${formatHour(branch.open_time)} إلى ${formatHour(branch.close_time)}`;
}

// Minutes an order has waited since it was placed
export function minutesWaiting(createdAt, now = Date.now()) {
  const t = Date.parse(createdAt);
  return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / 60000)) : 0;
}

export const LATE_ORDER_MINUTES = 10;

// "فرع دنقلا" for a branch named "دنقلا", without doubling the word for a
// branch whose name already starts with it ("فرع الخرطوم شارع 60").
export const branchTitle = (name) => {
  const n = String(name || '').trim();
  if (!n) return 'الفرع';
  return /^فرع(\s|$)/.test(n) ? n : `فرع ${n}`;
};
