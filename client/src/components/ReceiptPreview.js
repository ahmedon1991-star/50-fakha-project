import { useEffect, useState } from 'react';
import { getReceiptLink } from '../utils/receipts';

// Shows a bank-transfer receipt from its stored value (a private path or an
// older public link). Private receipts get a short-lived signed link.
export default function ReceiptPreview({ value }) {
  const [link, setLink] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLink('');
    setFailed(false);
    getReceiptLink(value).then((url) => {
      if (cancelled) return;
      if (url) setLink(url);
      else setFailed(true);
    });
    return () => { cancelled = true; };
  }, [value]);

  if (failed) {
    return <span className="text-rose-600 text-xs font-bold">تعذر تحميل الإيصال، أعد فتح الطلب.</span>;
  }
  if (!link) {
    return <span className="text-slate-400 text-xs">جاري تحميل الإيصال...</span>;
  }

  return (
    <a
      href={link}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-block relative overflow-hidden rounded-xl border border-slate-200 group hover:shadow-md transition-shadow"
    >
      <img
        src={link}
        alt="إشعار التحويل البنكي"
        className="max-h-48 w-auto object-contain bg-slate-50"
      />
      <div className="absolute inset-0 bg-slate-950/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-xs font-bold transition-opacity">
        اضغط للتكبير 🔍
      </div>
    </a>
  );
}
