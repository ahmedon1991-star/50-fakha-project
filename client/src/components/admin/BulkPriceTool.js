import { useState } from 'react';
import { supabase } from '../../supabaseClient';
import { branchErrorMessage } from '../../utils/branches';
import { toEnglishDigits } from '../../utils/digits';

// Raise or lower every price of the branch (or one category) by a percentage,
// sizes and discount prices included, rounded to a tidy amount.
export default function BulkPriceTool({ branchId, branchName, categories, onDone }) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState('');
  const [direction, setDirection] = useState('up');
  const [percent, setPercent] = useState('');
  const [roundTo, setRoundTo] = useState('500');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const apply = async (e) => {
    e.preventDefault();
    const value = Number(toEnglishDigits(percent));
    if (!value || value <= 0 || value > (direction === 'up' ? 300 : 90)) {
      setNote(direction === 'up' ? 'اكتب نسبة من 1 إلى 300' : 'اكتب نسبة من 1 إلى 90');
      return;
    }
    const signed = direction === 'up' ? value : -value;
    const where = category ? `قسم «${category}»` : 'كل المنيو';
    if (!window.confirm(`${direction === 'up' ? 'زيادة' : 'تخفيض'} أسعار ${where} في فرع ${branchName} بنسبة ${value}%؟`)) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('bulk_update_prices', {
      p_branch: branchId,
      p_category: category || null,
      p_percent: signed,
      p_round_to: Number(roundTo)
    });
    setBusy(false);
    if (error) { setNote(branchErrorMessage(error, 'تعذر تغيير الأسعار')); return; }
    setNote(`تم تغيير أسعار ${data} منتج ✅`);
    setPercent('');
    onDone();
  };

  if (!open) {
    return (
      <button type="button" onClick={() => { setOpen(true); setNote(''); }} className="bg-amber-50 text-amber-800 border border-amber-200 font-bold text-sm px-4 py-2.5 rounded-xl">
        💹 تغيير الأسعار دفعة واحدة
      </button>
    );
  }

  return (
    <form onSubmit={apply} className="bg-amber-50 border border-amber-200 p-4 rounded-2xl space-y-3 w-full">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-bold text-amber-900">💹 تغيير الأسعار دفعة واحدة — فرع {branchName}</h4>
        <button type="button" onClick={() => setOpen(false)} className="text-amber-800 text-sm font-bold">✕</button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="px-3 py-2 border border-amber-200 rounded-xl text-sm bg-white">
          <option value="">كل المنيو</option>
          {categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
        </select>
        <select value={direction} onChange={(e) => setDirection(e.target.value)} className="px-3 py-2 border border-amber-200 rounded-xl text-sm bg-white">
          <option value="up">زيادة ⬆️</option>
          <option value="down">تخفيض ⬇️</option>
        </select>
        <input
          value={percent}
          onChange={(e) => setPercent(e.target.value)}
          inputMode="decimal"
          placeholder="النسبة %"
          className="px-3 py-2 border border-amber-200 rounded-xl text-sm bg-white text-center"
        />
        <select value={roundTo} onChange={(e) => setRoundTo(e.target.value)} className="px-3 py-2 border border-amber-200 rounded-xl text-sm bg-white">
          <option value="1">بدون تقريب</option>
          <option value="100">قرّب لأقرب 100</option>
          <option value="500">قرّب لأقرب 500</option>
          <option value="1000">قرّب لأقرب 1,000</option>
        </select>
      </div>
      <p className="text-xs text-amber-800">بيتغير السعر وسعر التخفيض وأسعار الأحجام، في الفرع ده بس.</p>
      {note && <p className="text-sm font-bold text-amber-900">{note}</p>}
      <button type="submit" disabled={busy} className="w-full bg-amber-600 hover:bg-amber-700 disabled:bg-amber-300 text-white font-bold py-2.5 rounded-xl">
        {busy ? 'جاري التغيير...' : 'طبّق'}
      </button>
    </form>
  );
}
