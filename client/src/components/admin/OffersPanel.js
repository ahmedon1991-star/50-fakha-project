import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { branchErrorMessage } from '../../utils/branches';
import { toEnglishDigits } from '../../utils/digits';
import { formatMoney } from '../../utils/money';
import {
  OFFER_KINDS, offerSummary, offerStatus, offerAvailable, offerImage, comboPrices, toLocalInput
} from '../../utils/offers';

const EMPTY = {
  id: null,
  kind: 'product',
  title: '',
  description: '',
  image: '',
  active: true,
  start_at: '',
  end_at: '',
  percent: '',
  product_ids: [],
  items: [{ product_id: '', size: '' }, { product_id: '', size: '' }],
  buy_product_id: '',
  buy_size: '',
  buy_qty: '1',
  get_product_id: '',
  get_size: '',
  get_qty: '1',
  max_orders: ''
};

const sizesOf = (p) => (Array.isArray(p?.sizes) ? p.sizes : []);
const num = (v) => Number(toEnglishDigits(String(v ?? '')).trim());

// The branch's offers: discount on products, combos and "buy and get free".
// The invoice campaign (discount on the whole order) is the form above this.
export default function OffersPanel({ branchId, branchName, products = [], compressImage }) {
  const [offers, setOffers] = useState([]);
  const [report, setReport] = useState({});
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const productsById = useMemo(
    () => Object.fromEntries(products.map((p) => [p.id, p])),
    [products]
  );
  const sortedProducts = useMemo(
    () => [...products].sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar')),
    [products]
  );

  const load = async () => {
    if (!branchId) return;
    setLoading(true);
    const [{ data, error: err }, { data: rep }] = await Promise.all([
      supabase.from('offers').select('*').eq('branch_id', branchId)
        .order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
      supabase.rpc('offer_report', { p_branch: branchId })
    ]);
    if (err) setError(branchErrorMessage(err, 'تعذر تحميل العروض'));
    setOffers(data || []);
    setReport(Object.fromEntries((rep || []).map((r) => [r.offer_id, r])));
    setLoading(false);
  };

  useEffect(() => { load(); setForm(null); }, [branchId]); // eslint-disable-line

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const edit = (offer) => {
    setNote(''); setError('');
    setForm({
      ...EMPTY,
      ...offer,
      percent: offer.percent ? String(Number(offer.percent)) : '',
      start_at: toLocalInput(offer.start_at),
      end_at: toLocalInput(offer.end_at),
      items: offer.kind === 'combo' && offer.items?.length ? offer.items.map((it) => ({ product_id: it.product_id, size: it.size || '' })) : EMPTY.items,
      buy_product_id: offer.buy_product_id || '',
      buy_size: offer.buy_size || '',
      buy_qty: String(offer.buy_qty || 1),
      get_product_id: offer.get_product_id || '',
      get_size: offer.get_size || '',
      get_qty: String(offer.get_qty || 1),
      max_orders: offer.max_orders ? String(offer.max_orders) : ''
    });
  };

  const uploadImage = async (e) => {
    const raw = e.target.files?.[0];
    if (!raw) return;
    setUploading(true); setError('');
    try {
      let file = raw;
      try { file = await compressImage(raw, 1000, 1000, 0.75); } catch { /* original */ }
      const ext = (file.name || 'jpg').split('.').pop();
      const path = `offers/${branchId}/${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from('product-images')
        .upload(path, file, { cacheControl: '31536000', contentType: file.type, upsert: true });
      if (upErr) throw upErr;
      const { data: { publicUrl } } = supabase.storage.from('product-images').getPublicUrl(path);
      set('image', publicUrl);
    } catch (err) {
      setError(branchErrorMessage(err, 'تعذر رفع الصورة'));
    } finally {
      setUploading(false);
    }
  };

  // Checks the form and returns the row to save, or a message
  const buildRow = () => {
    const f = form;
    if (!f.title.trim()) return 'اكتب عنوان العرض';
    const percent = num(f.percent);
    const row = {
      branch_id: branchId,
      kind: f.kind,
      title: f.title.trim().slice(0, 80),
      description: f.description.trim().slice(0, 300),
      image: f.image || '',
      active: !!f.active,
      start_at: f.start_at ? new Date(f.start_at).toISOString() : null,
      end_at: f.end_at ? new Date(f.end_at).toISOString() : null,
      max_orders: f.max_orders ? Math.round(num(f.max_orders)) || null : null,
      percent: 0,
      product_ids: [],
      items: [],
      buy_product_id: null, buy_size: null, buy_qty: 1,
      get_product_id: null, get_size: null, get_qty: 1
    };
    if (row.start_at && row.end_at && row.end_at <= row.start_at) return 'وقت النهاية لازم يكون بعد البداية';
    if (f.kind === 'product') {
      if (!(percent > 0 && percent <= 90)) return 'نسبة الخصم من 1 إلى 90';
      if (f.product_ids.length === 0) return 'اختار منتج واحد على الأقل';
      row.percent = percent;
      row.product_ids = f.product_ids;
    } else if (f.kind === 'combo') {
      if (!(percent > 0 && percent <= 90)) return 'نسبة الخصم من 1 إلى 90';
      const items = f.items.filter((it) => it.product_id);
      if (items.length < 2) return 'الكومبو محتاج منتجين على الأقل';
      row.percent = percent;
      row.items = items.map((it) => (it.size ? { product_id: it.product_id, size: it.size } : { product_id: it.product_id }));
    } else {
      const buyQty = Math.round(num(f.buy_qty));
      const getQty = Math.round(num(f.get_qty));
      if (!f.buy_product_id || !f.get_product_id) return 'اختار المنتج البيشتريه العميل والمنتج الهدية';
      if (!(buyQty >= 1 && buyQty <= 20) || !(getQty >= 1 && getQty <= 20)) return 'الكمية من 1 إلى 20';
      Object.assign(row, {
        buy_product_id: f.buy_product_id, buy_size: f.buy_size || null, buy_qty: buyQty,
        get_product_id: f.get_product_id, get_size: f.get_size || null, get_qty: getQty
      });
    }
    return row;
  };

  const save = async (e) => {
    e.preventDefault();
    setNote(''); setError('');
    const row = buildRow();
    if (typeof row === 'string') { setError(row); return; }
    setBusy(true);
    const { error: err } = form.id
      ? await supabase.from('offers').update(row).eq('id', form.id)
      : await supabase.from('offers').insert(row);
    setBusy(false);
    if (err) { setError(branchErrorMessage(err, 'تعذر حفظ العرض')); return; }
    setNote(form.id ? 'تم حفظ التعديل ✅' : 'تمت إضافة العرض ✅');
    setForm(null);
    load();
  };

  const toggle = async (offer) => {
    setNote(''); setError('');
    const { error: err } = await supabase.from('offers').update({ active: !offer.active }).eq('id', offer.id);
    if (err) { setError(branchErrorMessage(err, 'تعذر تعديل العرض')); return; }
    setNote(!offer.active ? `شغّلت «${offer.title}» 🟢` : `وقفت «${offer.title}» ⏸️`);
    load();
  };

  const remove = async (offer) => {
    if (!window.confirm(`حذف العرض «${offer.title}» نهائياً؟\nالطلبات القديمة بتفضل زي ما هي.`)) return;
    const { error: err } = await supabase.from('offers').delete().eq('id', offer.id);
    if (err) { setError(branchErrorMessage(err, 'تعذر حذف العرض')); return; }
    setNote('تم حذف العرض');
    load();
  };

  const productSelect = (value, onChange, placeholder = 'اختار منتج') => (
    <select value={value} onChange={(e) => onChange(e.target.value)}
      className="w-full min-w-0 px-2 py-2 border border-slate-200 rounded-lg bg-white text-sm">
      <option value="">{placeholder}</option>
      {sortedProducts.map((p) => (
        <option key={p.id} value={p.id}>{p.name}{p.available === false ? ' (غير متوفر)' : ''}</option>
      ))}
    </select>
  );

  const sizeSelect = (productId, value, onChange) => {
    const sizes = sizesOf(productsById[productId]);
    if (sizes.length === 0) return null;
    return (
      <select value={value} onChange={(e) => onChange(e.target.value)}
        className="w-28 shrink-0 px-2 py-2 border border-slate-200 rounded-lg bg-white text-sm">
        <option value="">أي حجم</option>
        {sizes.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
      </select>
    );
  };

  const campaignReport = report.campaign;

  return (
    <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-100 shadow-sm space-y-4 text-right" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div className="min-w-0">
          <h3 className="text-lg font-bold text-slate-800">🎁 عروض المنتجات — فرع {branchName}</h3>
          <p className="text-xs text-slate-500 mt-1">
            القطعة بتاخد عرض واحد بس، والعميل بياخد الأوفر ليهو بين حملة الفاتورة وعروض المنتجات. عرض التوصيل بيتجمع مع أي عرض.
          </p>
        </div>
        {!form && (
          <button type="button" onClick={() => { setNote(''); setError(''); setForm({ ...EMPTY }); }}
            className="bg-[#F3760C] text-white text-sm font-bold px-4 py-2 rounded-xl">
            + عرض جديد
          </button>
        )}
      </div>

      {campaignReport && (
        <p className="text-xs text-slate-600 bg-slate-50 rounded-lg p-2">
          📢 حملة الفاتورة: {campaignReport.orders} طلب — مبيعات {formatMoney(campaignReport.sales)} ج.س — وفّرت للعملاء {formatMoney(campaignReport.saving)} ج.س
        </p>
      )}
      {note && <p className="text-sm font-bold text-emerald-700 bg-emerald-50 rounded-lg p-2">{note}</p>}
      {error && <p className="text-sm font-bold text-rose-700 bg-rose-50 rounded-lg p-2">{error}</p>}

      {form && (
        <form onSubmit={save} className="space-y-3 bg-orange-50/50 border border-orange-200 rounded-2xl p-4">
          <div className="grid grid-cols-3 gap-2">
            {Object.entries(OFFER_KINDS).map(([kind, label]) => (
              <button key={kind} type="button" onClick={() => set('kind', kind)}
                className={`text-xs font-bold px-2 py-2 rounded-xl border ${form.kind === kind ? 'bg-[#F3760C] text-white border-[#F3760C]' : 'bg-white text-slate-700 border-slate-200'}`}>
                {label}
              </button>
            ))}
          </div>

          <input value={form.title} onChange={(e) => set('title', e.target.value)} maxLength={80}
            placeholder="عنوان العرض، مثال: عرض المانجو" className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-sm font-bold" />
          <textarea value={form.description} onChange={(e) => set('description', e.target.value)} maxLength={300} rows={2}
            placeholder="وصف قصير (اختياري)" className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-sm" />

          {(form.kind === 'product' || form.kind === 'combo') && (
            <label className="block text-xs font-bold text-slate-700">
              نسبة الخصم %
              <input value={form.percent} onChange={(e) => set('percent', e.target.value)} inputMode="decimal"
                placeholder="مثال: 20" className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-sm" />
            </label>
          )}

          {form.kind === 'product' && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-700">المنتجات ({form.product_ids.length})</p>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ابحث عن منتج"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-sm" />
              <div className="max-h-56 overflow-y-auto bg-white border border-slate-200 rounded-lg divide-y">
                {sortedProducts.filter((p) => !search.trim() || String(p.name).includes(search.trim())).map((p) => (
                  <label key={p.id} className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer">
                    <input type="checkbox" checked={form.product_ids.includes(p.id)}
                      onChange={(e) => set('product_ids', e.target.checked
                        ? [...form.product_ids, p.id]
                        : form.product_ids.filter((id) => id !== p.id))} />
                    <span className="min-w-0 truncate">{p.name}</span>
                    {p.available === false && <span className="text-[10px] text-rose-600">غير متوفر</span>}
                  </label>
                ))}
              </div>
            </div>
          )}

          {form.kind === 'combo' && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-700">منتجات الكومبو (قطعة من كل واحد)</p>
              {form.items.map((it, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  {productSelect(it.product_id, (v) => set('items', form.items.map((x, j) => (j === idx ? { product_id: v, size: '' } : x))))}
                  {sizeSelect(it.product_id, it.size, (v) => set('items', form.items.map((x, j) => (j === idx ? { ...x, size: v } : x))))}
                  {form.items.length > 2 && (
                    <button type="button" onClick={() => set('items', form.items.filter((_, j) => j !== idx))}
                      className="text-rose-600 font-bold px-1">✕</button>
                  )}
                </div>
              ))}
              {form.items.length < 6 && (
                <button type="button" onClick={() => set('items', [...form.items, { product_id: '', size: '' }])}
                  className="text-xs font-bold text-orange-700">+ أضف منتج</button>
              )}
              {form.items.filter((it) => it.product_id).length >= 2 && num(form.percent) > 0 && (() => {
                const { before, after } = comboPrices({ items: form.items.filter((it) => it.product_id), percent: num(form.percent) }, productsById);
                return <p className="text-xs text-slate-600">سعر الكومبو: <s>{formatMoney(before)}</s> ← <b>{formatMoney(after)} ج.س</b></p>;
              })()}
            </div>
          )}

          {form.kind === 'bogo' && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-700">لمن العميل يشتري:</p>
              <div className="flex items-center gap-2">
                <input value={form.buy_qty} onChange={(e) => set('buy_qty', e.target.value)} inputMode="numeric"
                  className="w-14 shrink-0 px-2 py-2 border border-slate-200 rounded-lg bg-white text-sm text-center" />
                {productSelect(form.buy_product_id, (v) => setForm((f) => ({ ...f, buy_product_id: v, buy_size: '' })))}
                {sizeSelect(form.buy_product_id, form.buy_size, (v) => set('buy_size', v))}
              </div>
              <p className="text-xs font-bold text-slate-700">بياخد هدية 🎁:</p>
              <div className="flex items-center gap-2">
                <input value={form.get_qty} onChange={(e) => set('get_qty', e.target.value)} inputMode="numeric"
                  className="w-14 shrink-0 px-2 py-2 border border-slate-200 rounded-lg bg-white text-sm text-center" />
                {productSelect(form.get_product_id, (v) => setForm((f) => ({ ...f, get_product_id: v, get_size: '' })))}
                {sizeSelect(form.get_product_id, form.get_size, (v) => set('get_size', v))}
              </div>
              <p className="text-[11px] text-slate-500">الهدية بتنضاف للطلب براها. لو منتج الهدية فيهو أحجام وما حددت حجم، بتكون أول حجم في المنيو.</p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="block text-xs font-bold text-slate-700">
              يبدأ (اختياري)
              <input type="datetime-local" value={form.start_at} onChange={(e) => set('start_at', e.target.value)}
                className="mt-1 w-full px-2 py-2 border border-slate-200 rounded-lg bg-white text-sm" dir="ltr" />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              ينتهي (اختياري)
              <input type="datetime-local" value={form.end_at} onChange={(e) => set('end_at', e.target.value)}
                className="mt-1 w-full px-2 py-2 border border-slate-200 rounded-lg bg-white text-sm" dir="ltr" />
            </label>
          </div>
          <label className="block text-xs font-bold text-slate-700">
            الحد الأقصى لعدد الطلبات (اختياري)
            <input value={form.max_orders} onChange={(e) => set('max_orders', e.target.value)} inputMode="numeric"
              placeholder="مثال: 100 — فاضي يعني بدون حد" className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-sm" />
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs font-bold text-slate-700 bg-white border border-slate-200 rounded-lg px-3 py-2 cursor-pointer">
              {uploading ? 'جاري الرفع...' : form.image ? '🖼️ غيّر الصورة' : '🖼️ صورة العرض (اختياري)'}
              <input type="file" accept="image/*" className="hidden" onChange={uploadImage} disabled={uploading} />
            </label>
            {form.image && (
              <>
                <img src={form.image} alt="" className="w-12 h-12 rounded-lg object-cover border" />
                <button type="button" onClick={() => set('image', '')} className="text-xs text-rose-600 font-bold">شيل الصورة</button>
              </>
            )}
          </div>

          <label className="flex items-center gap-2 text-sm font-bold text-slate-700">
            <input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} />
            العرض شغال
          </label>

          <div className="flex gap-2">
            <button type="submit" disabled={busy || uploading}
              className="flex-1 bg-[#F3760C] disabled:opacity-60 text-white font-bold py-2.5 rounded-xl text-sm">
              {busy ? 'جاري الحفظ...' : form.id ? '💾 احفظ التعديل' : '💾 أضف العرض'}
            </button>
            <button type="button" onClick={() => setForm(null)} className="px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-sm font-bold">
              إلغاء
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">جاري التحميل...</p>
      ) : offers.length === 0 ? (
        <p className="text-sm text-slate-500">ما في عروض منتجات في الفرع ده لسه.</p>
      ) : (
        <div className="space-y-3">
          {offers.map((offer) => {
            const rep = report[offer.id];
            const status = offerStatus(offer, rep);
            const image = offerImage(offer, productsById);
            const unavailable = offer.active && !offerAvailable(offer, productsById);
            return (
              <div key={offer.id} className="border border-slate-200 rounded-2xl p-3 flex gap-3">
                {image ? (
                  <img src={image} alt="" className="w-14 h-14 rounded-xl object-cover border shrink-0" />
                ) : (
                  <div className="w-14 h-14 rounded-xl bg-orange-50 flex items-center justify-center text-2xl shrink-0">🎁</div>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-800 text-sm">{offer.title}</span>
                    <span className="text-[10px] font-bold bg-slate-100 text-slate-700 rounded-full px-2 py-0.5">{OFFER_KINDS[offer.kind]}</span>
                    <span className="text-[10px] font-bold bg-slate-800 text-white rounded-full px-2 py-0.5">{status.label}</span>
                  </div>
                  <p className="text-xs text-slate-600 break-words">{offerSummary(offer, productsById)}</p>
                  {unavailable && <p className="text-[11px] font-bold text-rose-600">منتجات العرض غير متوفرة، فالعرض مخفي عن العملاء</p>}
                  <p className="text-[11px] text-slate-500">
                    {rep ? `${rep.orders} طلب — مبيعات ${formatMoney(rep.sales)} ج.س — التخفيض ${formatMoney(rep.saving)} ج.س` : 'لسه ما في طلبات'}
                    {offer.max_orders ? ` — الحد ${offer.max_orders} طلب` : ''}
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button type="button" onClick={() => toggle(offer)}
                      className={`text-xs font-bold px-3 py-1.5 rounded-lg ${offer.active ? 'bg-slate-100 text-slate-700' : 'bg-emerald-600 text-white'}`}>
                      {offer.active ? '⏸️ وقّف' : '▶️ شغّل'}
                    </button>
                    <button type="button" onClick={() => edit(offer)} className="text-xs font-bold px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700">✏️ تعديل</button>
                    <button type="button" onClick={() => remove(offer)} className="text-xs font-bold px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700">🗑️ حذف</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
