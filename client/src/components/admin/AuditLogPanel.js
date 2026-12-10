import { useEffect, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { branchErrorMessage } from '../../utils/branches';

const PAGE = 50;

const ENTITY = {
  products: 'منتج',
  categories: 'قسم',
  branches: 'الفرع',
  app_settings: 'الإعدادات',
  orders: 'طلب',
  profiles: 'صلاحية'
};

const ACTION = { insert: 'إضافة', update: 'تعديل', delete: 'حذف' };

const FIELD = {
  name: 'الاسم',
  price: 'السعر',
  discount_price: 'سعر التخفيض',
  sizes: 'الأحجام',
  available: 'متوفر',
  category: 'القسم',
  image: 'الصورة',
  description: 'الوصف',
  status: 'الحالة',
  accepting_orders: 'استقبال الطلبات',
  active: 'الفرع شغال',
  delivery_fee: 'رسوم التوصيل',
  delivery_offer_enabled: 'عرض التوصيل',
  whatsapp_phone: 'الواتساب',
  contact_phone: 'رقم التواصل',
  contact_email: 'إيميل التواصل',
  bank_name: 'البنك',
  bank_account: 'رقم الحساب',
  bank_holder_name: 'صاحب الحساب',
  slider_images: 'صور السلايدر',
  campaign_active: 'الحملة',
  campaign_discount_percentage: 'نسبة الحملة',
  is_admin: 'أدمن',
  admin_branch_id: 'فرع الأدمن'
};

function shortValue(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (value === true) return 'نعم';
  if (value === false) return 'لا';
  if (typeof value === 'object') return Array.isArray(value) ? `${value.length} عنصر` : '…';
  const text = String(value);
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}

// What changed, in a line: "السعر: 20000 ← 22000، متوفر: نعم ← لا"
export function describeChanges(entry) {
  const changes = entry?.changes || {};
  if (entry?.action !== 'update') {
    const parts = [];
    if (changes.price !== undefined) parts.push(`السعر ${shortValue(changes.price)}`);
    if (changes.category) parts.push(`القسم ${shortValue(changes.category)}`);
    return parts.join('، ');
  }
  return Object.entries(changes)
    .map(([key, pair]) => {
      const [before, after] = Array.isArray(pair) ? pair : [undefined, pair];
      return `${FIELD[key] || key}: ${shortValue(before)} ← ${shortValue(after)}`;
    })
    .join('، ');
}

export default function AuditLogPanel({ branchId, branches }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [hasMore, setHasMore] = useState(false);

  const load = async (offset = 0) => {
    setLoading(true);
    let query = supabase
      .from('audit_log')
      .select('*')
      .order('at', { ascending: false })
      .range(offset, offset + PAGE - 1);
    if (branchId) query = query.eq('branch_id', branchId);
    const { data, error } = await query;
    setLoading(false);
    if (error) { setErrorText(branchErrorMessage(error, 'تعذر تحميل سجل التعديلات')); return; }
    setErrorText('');
    setRows((prev) => (offset === 0 ? data || [] : [...prev, ...(data || [])]));
    setHasMore((data || []).length === PAGE);
  };

  useEffect(() => { load(0); }, [branchId]); // eslint-disable-line

  const branchName = (id) => branches.find((b) => b.id === id)?.name || '';

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 mb-2">
        <span className="text-3xl">📝</span>
        <div className="min-w-0">
          <h2 className="text-2xl font-extrabold text-slate-900">سجل التعديلات</h2>
          <p className="text-slate-500 text-sm">مين غيّر شنو ومتين{branchId ? ` — فرع ${branchName(branchId)}` : ' — كل الفروع'}</p>
        </div>
      </div>
      {errorText && <div className="bg-rose-50 text-rose-800 p-3 rounded-xl text-sm font-semibold">❌ {errorText}</div>}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm divide-y divide-slate-100">
        {rows.length === 0 && !loading && <p className="p-6 text-center text-slate-500 text-sm">ما في تعديلات لسه</p>}
        {rows.map((r) => (
          <div key={r.id} className="p-3 space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span className="font-bold text-slate-800">{r.user_name || 'النظام'}</span>
              <span className="text-slate-500">{ACTION[r.action] || r.action}</span>
              <span className="font-bold text-slate-700">{ENTITY[r.entity] || r.entity}</span>
              {r.label && <span className="text-slate-700 break-all">«{r.label}»</span>}
              {!branchId && r.branch_id && <span className="text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded-lg">{branchName(r.branch_id)}</span>}
            </div>
            {describeChanges(r) && <p className="text-xs text-slate-600 break-words">{describeChanges(r)}</p>}
            <p className="text-[11px] text-slate-400" dir="ltr">{new Date(r.at).toLocaleString('en-GB')}</p>
          </div>
        ))}
      </div>
      {hasMore && (
        <button type="button" disabled={loading} onClick={() => load(rows.length)} className="w-full bg-slate-100 text-slate-700 font-bold py-2.5 rounded-xl text-sm">
          {loading ? 'جاري التحميل...' : 'عرض المزيد'}
        </button>
      )}
    </div>
  );
}
