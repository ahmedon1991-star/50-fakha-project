import { useEffect, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { formatMoney } from '../../utils/money';
import {
  DONGOLA_ID,
  normalizeBranchCode,
  isValidBranchCode,
  branchErrorMessage,
  branchAddressLine
} from '../../utils/branches';

const PERIODS = [
  { id: 'today', label: 'اليوم' },
  { id: 'week', label: 'آخر 7 أيام' },
  { id: 'month', label: 'آخر 30 يوم' }
];

function periodStart(id) {
  const start = new Date();
  if (id === 'today') start.setHours(0, 0, 0, 0);
  else if (id === 'week') start.setDate(start.getDate() - 7);
  else start.setDate(start.getDate() - 30);
  return start;
}

const inputClass = 'w-full px-3 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:outline-none text-sm';

// The owner's page: every branch, its admins and its numbers.
export default function BranchesPanel({ branches, onBranchesChanged, onEnterBranch }) {
  const [message, setMessage] = useState('');
  const [errorText, setErrorText] = useState('');
  const [busy, setBusy] = useState(false);

  const [newBranch, setNewBranch] = useState({ name: '', code: '', state: '', city: '', copyFrom: DONGOLA_ID });
  const [editing, setEditing] = useState(null);

  const [admins, setAdmins] = useState([]);
  const [newAdmin, setNewAdmin] = useState({ email: '', branchId: DONGOLA_ID });

  const [period, setPeriod] = useState('today');
  const [report, setReport] = useState({});

  const say = (text) => { setMessage(text); setErrorText(''); };
  const fail = (err, fallback) => { setErrorText(branchErrorMessage(err, fallback)); setMessage(''); };

  const loadAdmins = async () => {
    const { data, error } = await supabase.rpc('owner_list_admins');
    if (error) { fail(error, 'تعذر تحميل قائمة الأدمن'); return; }
    setAdmins(data || []);
  };

  const loadReport = async () => {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from('orders')
        .select('branch_id, total_amount, status')
        .eq('admin_cleared', false)
        .gte('created_at', periodStart(period).toISOString())
        .order('created_at', { ascending: false })
        .range(from, from + 999);
      if (error) { fail(error, 'تعذر تحميل التقارير'); return; }
      rows.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    const byBranch = {};
    rows.forEach((o) => {
      const r = byBranch[o.branch_id] || (byBranch[o.branch_id] = { orders: 0, pending: 0, cancelled: 0, sales: 0 });
      r.orders += 1;
      if (o.status === 'قيد الانتظار') r.pending += 1;
      if (o.status === 'ملغي') r.cancelled += 1;
      else r.sales += Number(o.total_amount) || 0;
    });
    setReport(byBranch);
  };

  useEffect(() => { loadAdmins(); }, []); // eslint-disable-line
  useEffect(() => { loadReport(); }, [period]); // eslint-disable-line

  const branchName = (id) => branches.find((b) => b.id === id)?.name || 'بدون فرع';

  const handleCreate = async (e) => {
    e.preventDefault();
    const code = normalizeBranchCode(newBranch.code);
    if (!newBranch.name.trim()) { setErrorText('اكتب اسم الفرع'); return; }
    if (!isValidBranchCode(code)) { setErrorText('رمز الفاتورة لازم يكون من 2 إلى 4 حروف إنجليزية، مثل KH'); return; }
    setBusy(true);
    const { error } = await supabase.rpc('owner_create_branch', {
      p_name: newBranch.name.trim(),
      p_code: code,
      p_state: newBranch.state.trim(),
      p_city: newBranch.city.trim(),
      p_copy_from: newBranch.copyFrom || null
    });
    setBusy(false);
    if (error) { fail(error, 'تعذر إنشاء الفرع'); return; }
    say(`تم إنشاء فرع ${newBranch.name.trim()} ✅ الطلبات فيه مقفولة لحدي ما تفتحها، وأضف ليهو أدمن من تحت.`);
    setNewBranch({ name: '', code: '', state: '', city: '', copyFrom: DONGOLA_ID });
    onBranchesChanged();
  };

  const updateBranch = async (branch, changes, doneText) => {
    setBusy(true);
    const { error } = await supabase.from('branches').update(changes).eq('id', branch.id);
    setBusy(false);
    if (error) { fail(error, 'تعذر حفظ التعديل'); return false; }
    say(doneText);
    onBranchesChanged();
    return true;
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    const code = normalizeBranchCode(editing.code);
    if (!editing.name.trim()) { setErrorText('اكتب اسم الفرع'); return; }
    if (!isValidBranchCode(code)) { setErrorText('رمز الفاتورة لازم يكون من 2 إلى 4 حروف إنجليزية'); return; }
    const ok = await updateBranch(
      editing,
      { name: editing.name.trim(), code, sort_order: Number(editing.sort_order) || 0 },
      'تم حفظ بيانات الفرع ✅'
    );
    if (ok) setEditing(null);
  };

  const handleToggleActive = (branch) => {
    const stopping = branch.active;
    if (stopping && !window.confirm(`إيقاف فرع ${branch.name}؟ العملاء ما حيشوفوه، والطلبات فيه بتقفل. تقدر ترجعه في أي وقت.`)) return;
    updateBranch(
      branch,
      stopping ? { active: false, accepting_orders: false } : { active: true },
      stopping ? `تم إيقاف فرع ${branch.name}` : `رجع فرع ${branch.name} ✅ (الطلبات فيه لسه مقفولة)`
    );
  };

  const handleToggleOrders = (branch) => {
    updateBranch(
      branch,
      { accepting_orders: !branch.accepting_orders },
      !branch.accepting_orders ? `فتحت الطلبات في فرع ${branch.name} 🟢` : `قفلت الطلبات في فرع ${branch.name} 🔴`
    );
  };

  const handleDelete = async (branch) => {
    if (!window.confirm(`حذف فرع ${branch.name} نهائياً مع المنيو بتاعو؟`)) return;
    setBusy(true);
    const { error } = await supabase.rpc('owner_delete_branch', { p_branch: branch.id });
    setBusy(false);
    if (error) { fail(error, 'تعذر حذف الفرع'); return; }
    say(`تم حذف فرع ${branch.name}`);
    onBranchesChanged();
  };

  const handleAddAdmin = async (e) => {
    e.preventDefault();
    if (!newAdmin.email.trim()) { setErrorText('اكتب إيميل الأدمن'); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc('owner_set_branch_admin', {
      p_email: newAdmin.email.trim(),
      p_branch: newAdmin.branchId
    });
    setBusy(false);
    if (error) { fail(error, 'تعذر إضافة الأدمن'); return; }
    say(`${data || newAdmin.email.trim()} بقى أدمن فرع ${branchName(newAdmin.branchId)} ✅`);
    setNewAdmin({ email: '', branchId: newAdmin.branchId });
    loadAdmins();
  };

  const handleMoveAdmin = async (admin, branchId) => {
    if (branchId === admin.branch_id) return;
    setBusy(true);
    const { error } = await supabase.rpc('owner_set_branch_admin', { p_email: admin.email, p_branch: branchId });
    setBusy(false);
    if (error) { fail(error, 'تعذر نقل الأدمن'); return; }
    say(`${admin.name || admin.email} انتقل لفرع ${branchName(branchId)} ✅`);
    loadAdmins();
  };

  const handleRevokeAdmin = async (admin) => {
    if (!window.confirm(`سحب صلاحية الأدمن من ${admin.name || admin.email}؟ حسابو بيفضل حساب عميل عادي.`)) return;
    setBusy(true);
    const { error } = await supabase.rpc('owner_revoke_admin', { p_user: admin.id });
    setBusy(false);
    if (error) { fail(error, 'تعذر سحب الصلاحية'); return; }
    say(`تم سحب صلاحية الأدمن من ${admin.name || admin.email}`);
    loadAdmins();
  };

  const totals = Object.values(report).reduce(
    (t, r) => ({ orders: t.orders + r.orders, sales: t.sales + r.sales, pending: t.pending + r.pending }),
    { orders: 0, sales: 0, pending: 0 }
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 mb-2">
        <span className="text-3xl">🏬</span>
        <div className="min-w-0">
          <h2 className="text-2xl font-extrabold text-slate-900">الفروع</h2>
          <p className="text-slate-500 text-sm">صفحة المالك: الفروع، والأدمن، وأرقام كل فرع</p>
        </div>
      </div>

      {message && (
        <div className="bg-emerald-50 border-r-4 border-emerald-500 text-emerald-800 p-4 rounded-xl text-sm font-semibold">✅ {message}</div>
      )}
      {errorText && (
        <div className="bg-rose-50 border-r-4 border-rose-500 text-rose-800 p-4 rounded-xl text-sm font-semibold">❌ {errorText}</div>
      )}

      {/* Numbers per branch */}
      <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-bold text-slate-800">📊 أرقام الفروع</h3>
          <div className="flex flex-wrap gap-1.5">
            {PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                className={`text-xs font-bold px-3 py-1.5 rounded-lg border ${period === p.id ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200'}`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead>
              <tr className="text-slate-500 border-b">
                <th className="py-2 font-bold">الفرع</th>
                <th className="py-2 font-bold">الطلبات</th>
                <th className="py-2 font-bold">قيد الانتظار</th>
                <th className="py-2 font-bold">المبيعات</th>
              </tr>
            </thead>
            <tbody>
              {branches.map((b) => {
                const r = report[b.id] || { orders: 0, pending: 0, sales: 0 };
                return (
                  <tr key={b.id} className="border-b border-slate-50">
                    <td className="py-2 font-bold text-slate-800">{b.name}</td>
                    <td className="py-2">{r.orders}</td>
                    <td className="py-2">{r.pending}</td>
                    <td className="py-2 font-bold text-emerald-700 whitespace-nowrap">{formatMoney(r.sales)} ج.س</td>
                  </tr>
                );
              })}
              <tr className="bg-slate-50">
                <td className="py-2 font-black text-slate-900">كل الفروع</td>
                <td className="py-2 font-black">{totals.orders}</td>
                <td className="py-2 font-black">{totals.pending}</td>
                <td className="py-2 font-black text-emerald-700 whitespace-nowrap">{formatMoney(totals.sales)} ج.س</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Branch cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {branches.map((b) => (
          <div key={b.id} className={`bg-white p-5 rounded-2xl border shadow-sm space-y-3 min-w-0 ${b.active ? 'border-slate-100' : 'border-rose-200 opacity-80'}`}>
            {editing?.id === b.id ? (
              <form onSubmit={handleSaveEdit} className="space-y-2">
                <label className="block text-xs font-bold text-slate-600">اسم الفرع</label>
                <input className={inputClass} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                <label className="block text-xs font-bold text-slate-600">رمز الفاتورة (حروف إنجليزية)</label>
                <input className={inputClass} dir="ltr" value={editing.code} onChange={(e) => setEditing({ ...editing, code: normalizeBranchCode(e.target.value) })} />
                <label className="block text-xs font-bold text-slate-600">الترتيب في القائمة</label>
                <input className={inputClass} type="number" value={editing.sort_order} onChange={(e) => setEditing({ ...editing, sort_order: e.target.value })} />
                <div className="flex flex-wrap gap-2 pt-1">
                  <button type="submit" disabled={busy} className="bg-emerald-600 text-white text-sm font-bold px-4 py-2 rounded-xl">حفظ</button>
                  <button type="button" onClick={() => setEditing(null)} className="bg-slate-100 text-slate-700 text-sm font-bold px-4 py-2 rounded-xl">إلغاء</button>
                </div>
              </form>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-lg font-black text-slate-900">
                      {b.name} <span className="text-xs font-mono text-slate-500" dir="ltr">{b.code}-</span>
                    </h3>
                    <p className="text-xs text-slate-500 break-words">{branchAddressLine(b) || 'العنوان لسه ما اتكتب'}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <span className={`text-xs font-bold px-2 py-1 rounded-lg ${b.active ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                      {b.active ? 'شغال' : 'موقوف'}
                    </span>
                    <span className={`text-xs font-bold px-2 py-1 rounded-lg ${b.accepting_orders ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                      {b.accepting_orders ? '🟢 الطلبات مفتوحة' : '🔴 الطلبات مقفولة'}
                    </span>
                  </div>
                </div>
                <p className="text-xs text-slate-500">
                  أدمن الفرع: {admins.filter((a) => a.branch_id === b.id && !a.is_owner).map((a) => a.name || a.email).join('، ') || 'ما في أدمن لسه'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => onEnterBranch(b.id)} className="bg-slate-800 text-white text-xs font-bold px-3 py-2 rounded-xl">
                    🔑 ادخل الفرع
                  </button>
                  {b.active && (
                    <button type="button" disabled={busy} onClick={() => handleToggleOrders(b)} className="bg-blue-50 text-blue-700 text-xs font-bold px-3 py-2 rounded-xl">
                      {b.accepting_orders ? 'قفل الطلبات' : 'افتح الطلبات'}
                    </button>
                  )}
                  <button type="button" onClick={() => setEditing({ id: b.id, name: b.name, code: b.code, sort_order: b.sort_order })} className="bg-slate-100 text-slate-700 text-xs font-bold px-3 py-2 rounded-xl">
                    ✏️ تعديل
                  </button>
                  <button type="button" disabled={busy} onClick={() => handleToggleActive(b)} className="bg-amber-50 text-amber-700 text-xs font-bold px-3 py-2 rounded-xl">
                    {b.active ? '⏸️ إيقاف' : '▶️ تشغيل'}
                  </button>
                  {b.id !== DONGOLA_ID && (
                    <button type="button" disabled={busy} onClick={() => handleDelete(b)} className="bg-rose-50 text-rose-700 text-xs font-bold px-3 py-2 rounded-xl">
                      🗑️ حذف
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* New branch */}
        <form onSubmit={handleCreate} className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm space-y-3">
          <h3 className="text-lg font-bold text-slate-800 border-b pb-2">➕ فرع جديد</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">اسم الفرع</label>
              <input className={inputClass} value={newBranch.name} onChange={(e) => setNewBranch({ ...newBranch, name: e.target.value })} placeholder="مثال: الخرطوم" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">رمز الفاتورة</label>
              <input className={inputClass} dir="ltr" value={newBranch.code} onChange={(e) => setNewBranch({ ...newBranch, code: normalizeBranchCode(e.target.value) })} placeholder="KH" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">الولاية</label>
              <input className={inputClass} value={newBranch.state} onChange={(e) => setNewBranch({ ...newBranch, state: e.target.value })} placeholder="ولاية الخرطوم" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">المدينة</label>
              <input className={inputClass} value={newBranch.city} onChange={(e) => setNewBranch({ ...newBranch, city: e.target.value })} placeholder="الخرطوم" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">المنيو</label>
            <select className={inputClass} value={newBranch.copyFrom} onChange={(e) => setNewBranch({ ...newBranch, copyFrom: e.target.value })}>
              {branches.map((b) => <option key={b.id} value={b.id}>انسخ منيو فرع {b.name}</option>)}
              <option value="">منيو فاضي</option>
            </select>
          </div>
          <p className="text-xs text-slate-500">الفرع الجديد بيبدأ والطلبات فيه مقفولة وعرض التوصيل مقفول. أدمن الفرع بيعدّل الأسعار والعنوان والتواصل، وبعدها بيفتح الطلبات.</p>
          <button type="submit" disabled={busy} className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-300 text-white font-bold py-2.5 rounded-xl">
            إنشاء الفرع
          </button>
        </form>

        {/* Admins */}
        <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm space-y-3">
          <h3 className="text-lg font-bold text-slate-800 border-b pb-2">👥 أدمن الفروع</h3>
          <ul className="space-y-2">
            {admins.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3 rounded-xl">
                <div className="min-w-0">
                  <p className="font-bold text-slate-800 text-sm">{a.name || 'بدون اسم'} {a.is_owner && <span className="text-xs text-amber-700">(المالك)</span>}</p>
                  <p className="text-xs text-slate-500 break-all" dir="ltr">{a.email}</p>
                </div>
                {a.is_owner ? (
                  <span className="text-xs font-bold text-slate-500">كل الفروع</span>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      className="px-2 py-1.5 border border-slate-200 rounded-lg text-xs"
                      value={a.branch_id || ''}
                      disabled={busy}
                      onChange={(e) => handleMoveAdmin(a, e.target.value)}
                    >
                      {!a.branch_id && <option value="">بدون فرع</option>}
                      {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </select>
                    <button type="button" disabled={busy} onClick={() => handleRevokeAdmin(a)} className="bg-rose-50 text-rose-700 text-xs font-bold px-2.5 py-1.5 rounded-lg">
                      سحب الصلاحية
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <form onSubmit={handleAddAdmin} className="space-y-2 border-t pt-3">
            <p className="text-xs text-slate-500">الشخص لازم يكون مسجل في التطبيق بنفس الإيميل أولاً.</p>
            <input className={inputClass} type="email" dir="ltr" value={newAdmin.email} onChange={(e) => setNewAdmin({ ...newAdmin, email: e.target.value })} placeholder="email@example.com" />
            <select className={inputClass} value={newAdmin.branchId} onChange={(e) => setNewAdmin({ ...newAdmin, branchId: e.target.value })}>
              {branches.map((b) => <option key={b.id} value={b.id}>أدمن فرع {b.name}</option>)}
            </select>
            <button type="submit" disabled={busy} className="w-full bg-slate-800 hover:bg-slate-900 text-white font-bold py-2.5 rounded-xl">
              إضافة أدمن
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
