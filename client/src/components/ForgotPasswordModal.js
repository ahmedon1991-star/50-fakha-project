import { useState } from 'react';
import { supabase } from '../supabaseClient';
import { useBranch } from '../context/BranchContext';

// "Forgot password": emails a temporary password (edge function forgot-password).
// The answer is the same whether or not the email is registered.
export default function ForgotPasswordModal({ initialEmail = '', onClose }) {
  const { branch, branches } = useBranch();
  const [email, setEmail] = useState(initialEmail);
  const [state, setState] = useState('form'); // form | sending | sent
  const [error, setError] = useState('');

  const contact = branch || branches?.[0] || null;
  const waPhone = String(contact?.whatsapp_phone || contact?.contact_phone || '')
    .replace(/[^\d]/g, '').replace(/^0/, '249');
  const waText = `السلام عليكم، نسيت كلمة المرور لحسابي في 50 فاكهة وما وصلتني رسالة الإيميل. الإيميل: ${email.trim()}`;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const clean = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setError('اكتب الإيميل صاح، زي name@gmail.com');
      return;
    }
    setState('sending');
    try {
      const { error: fnError } = await supabase.functions.invoke('forgot-password', { body: { email: clean } });
      if (fnError) {
        let reason = '';
        try { reason = (await fnError.context.json())?.reason || ''; } catch (_) { /* no body */ }
        throw Object.assign(new Error(reason || fnError.message), { reason });
      }
      setState('sent');
    } catch (err) {
      setState('form');
      const reason = err?.reason;
      if (reason === 'too_many') setError('طلبات كتيرة من الجهاز ده. جرّب بعد ساعة.');
      else if (reason === 'not_configured') setError('الخدمة دي لسه ما اتفعّلت. كلّم الفرع على الواتساب.');
      else if (reason === 'bad_email') setError('اكتب الإيميل صاح، زي name@gmail.com');
      else setError('ما قدرنا نرسل الرسالة هسي. جرّب تاني بعد شوية أو كلّم الفرع.');
    }
  };

  const box = { background: '#fff', borderRadius: '24px', padding: '24px', width: '100%', maxWidth: '400px', textAlign: 'right', fontFamily: "'Cairo', sans-serif" };
  const input = { width: '100%', padding: '12px 14px', borderRadius: '12px', border: '1.5px solid #F0E1CC', fontSize: '15px', direction: 'ltr', textAlign: 'left', background: '#FFFBF5' };
  const btn = { width: '100%', padding: '13px', borderRadius: '14px', border: 'none', background: '#F3760C', color: '#fff', fontWeight: 800, fontSize: '15px', cursor: 'pointer' };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(27,19,13,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
    >
      <div style={box} onClick={(e) => e.stopPropagation()} dir="rtl">
        <h3 style={{ fontSize: '19px', fontWeight: 900, color: '#1B130D', margin: 0 }}>🔑 نسيت كلمة المرور؟</h3>

        {state !== 'sent' ? (
          <form onSubmit={submit} style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <p style={{ fontSize: '14px', color: '#6B5C4F', margin: 0, lineHeight: 1.8 }}>
              اكتب الإيميل المسجّل في حسابك، ونرسل ليك عليه كلمة مرور مؤقتة.
            </p>
            <input
              id="forgot-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="example@gmail.com"
              style={input}
              required
            />
            {error && <p style={{ color: '#B91C1C', fontSize: '13px', fontWeight: 700, margin: 0 }}>{error}</p>}
            <button type="submit" style={{ ...btn, opacity: state === 'sending' ? 0.6 : 1 }} disabled={state === 'sending'}>
              {state === 'sending' ? 'جاري الإرسال...' : 'أرسل كلمة مرور مؤقتة'}
            </button>
          </form>
        ) : (
          <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <p style={{ fontSize: '14px', color: '#065F46', background: '#ECFDF5', borderRadius: '12px', padding: '12px', margin: 0, lineHeight: 1.9, fontWeight: 700 }}>
              ✅ لو الإيميل ده مسجّل عندنا، بتصلك رسالة فيها كلمة مرور مؤقتة خلال دقايق.
              ادخل بيها، وبعدها التطبيق بيطلب منك كلمة مرور جديدة.
            </p>
            <p style={{ fontSize: '13px', color: '#6B5C4F', margin: 0 }}>
              ما لقيت الرسالة؟ شوف مجلد «Spam» أو «الرسائل غير المرغوب فيها».
            </p>
            <button type="button" style={btn} onClick={onClose}>تمام، أرجع لتسجيل الدخول</button>
          </div>
        )}

        {waPhone && (
          <a
            href={`https://wa.me/${waPhone}?text=${encodeURIComponent(waText)}`}
            target="_blank"
            rel="noopener noreferrer"
            style={{ display: 'block', marginTop: '14px', textAlign: 'center', color: '#047857', fontWeight: 800, fontSize: '13px' }}
          >
            💬 ما وصلتني الرسالة؟ كلّم الفرع على الواتساب
          </a>
        )}
        {state !== 'sent' && (
          <button
            type="button"
            onClick={onClose}
            style={{ display: 'block', margin: '10px auto 0', background: 'none', border: 'none', color: '#6B5C4F', fontSize: '13px', cursor: 'pointer' }}
          >
            إلغاء
          </button>
        )}
      </div>
    </div>
  );
}
