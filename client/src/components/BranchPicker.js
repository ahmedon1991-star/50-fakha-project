import { useState } from 'react';
import { STOPPED_UNKNOWN, useBranch } from '../context/BranchContext';
import { branchAddressLine, branchTitle, currentPosition, formatKm, nearestBranch } from '../utils/branches';

// Choosing the branch: the nearest one is suggested from the phone's
// location (worked out on the phone, never saved), or picked from the list.
// mode "first": shown when the app opens with no branch chosen.
// mode "change": from the account settings; asks for confirmation.
export default function BranchPicker({ mode = 'first', onClose, onChosen }) {
  const { branches, branchId, chooseBranch, stoppedBranch } = useBranch();
  const [suggestion, setSuggestion] = useState(null);
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState('');

  const pick = async (branch) => {
    if (mode === 'change') {
      if (branch.id === branchId) { onClose?.(); return; }
      if (!window.confirm(`تغيير فرعك إلى ${branchTitle(branch.name)}؟\nالمنيو والأسعار والعروض بتبقى حسب الفرع الجديد، والأصناف الما موجودة فيهو بتتشال من السلة.`)) return;
    }
    await chooseBranch(branch.id);
    onChosen?.(branch);
    onClose?.();
  };

  const suggest = async () => {
    setNote('');
    setLocating(true);
    try {
      const { lat, lng } = await currentPosition();
      const near = nearestBranch(branches, lat, lng);
      if (near) setSuggestion(near);
      else setNote('الفروع لسه ما حددت مواقعها، اختار فرعك من القائمة');
    } catch {
      setNote('ما قدرنا نعرف موقعك. اختار فرعك من القائمة');
    } finally {
      setLocating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[300] bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4" dir="rtl">
      <div
        className="bg-[#FFF7EC] w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto"
        style={{ fontFamily: "'Cairo', sans-serif" }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-xl font-black text-[#1B130D]">
              {mode === 'change' ? 'تغيير الفرع' : stoppedBranch ? 'فرعك متوقف حالياً' : 'أهلاً بيك في 50 فاكهة 🍹'}
            </h2>
            <p className="text-sm text-[#6B5C4F] mt-1">اختار الفرع البتطلب منو</p>
          </div>
          {mode === 'change' && (
            <button type="button" onClick={onClose} className="text-[#6B5C4F] text-lg font-bold px-2">✕</button>
          )}
        </div>

        {mode === 'first' && stoppedBranch && (
          <div role="alert" className="bg-rose-50 border-2 border-rose-200 text-rose-800 rounded-2xl p-3 text-sm font-bold leading-relaxed">
            ⚠️ {stoppedBranch === STOPPED_UNKNOWN ? stoppedBranch : branchTitle(stoppedBranch)} متوقف حالياً وما بيستقبل طلبات.
            <span className="block font-semibold text-rose-700 mt-1">
              لو بتقدر تستلم من فرع تاني اختارو تحت. المنيو والأسعار وحساب التحويل بيكونوا بتاعين الفرع البتختارو.
            </span>
          </div>
        )}

        {suggestion ? (
          <div className="bg-white border-2 border-[#F3760C] rounded-2xl p-4 space-y-3">
            <p className="text-sm text-[#6B5C4F]">أقرب فرع ليك:</p>
            <p className="text-lg font-black text-[#1B130D]">
              {branchTitle(suggestion.branch.name)} <span className="text-sm font-bold text-[#C95A06]">({formatKm(suggestion.km)})</span>
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => pick(suggestion.branch)} className="flex-1 bg-[#F3760C] text-white font-black py-2.5 rounded-xl">
                تأكيد
              </button>
              <button type="button" onClick={() => setSuggestion(null)} className="flex-1 bg-[#FBF1E4] text-[#6B5C4F] font-bold py-2.5 rounded-xl border border-[#F0E1CC]">
                اختار غيرو
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={suggest}
            disabled={locating}
            className="w-full bg-[#1B130D] text-[#FFF7EC] font-black py-3 rounded-2xl"
          >
            {locating ? 'جاري تحديد موقعك...' : '📍 اقترح أقرب فرع ليا'}
          </button>
        )}
        {note && <p className="text-sm font-bold text-[#C95A06]">{note}</p>}

        <div className="space-y-2">
          {branches.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => pick(b)}
              className={`w-full text-right p-4 rounded-2xl border transition ${
                b.id === branchId ? 'bg-white border-[#F3760C] ring-2 ring-[#FDE9D3]' : 'bg-white border-[#F0E1CC] hover:border-[#FBBB82]'
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-black text-[#1B130D]">{branchTitle(b.name)}</span>
                {b.id === branchId && <span className="text-xs font-bold text-[#C95A06]">فرعك الحالي</span>}
                {!b.accepting_orders && b.id !== branchId && <span className="text-xs font-bold text-[#9C7A5A]">الطلبات مقفولة هسي</span>}
              </span>
              <span className="block text-xs text-[#6B5C4F] mt-1">{branchAddressLine(b)}</span>
            </button>
          ))}
        </div>

        <p className="text-[11px] text-[#9C7A5A] text-center">موقعك بيتحسب جوه تلفونك بس عشان نقترح الأقرب، وما بيتحفظ.</p>
      </div>
    </div>
  );
}
