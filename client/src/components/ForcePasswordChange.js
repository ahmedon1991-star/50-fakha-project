import { useState } from 'react';
import { supabase } from '../supabaseClient';
import { useAuth } from '../context/AuthContext';
import { toEnglishDigits } from '../utils/digits';

// Shown over everything after signing in with a temporary password
// ("forgot password"), until the customer sets a new one.
export default function ForcePasswordChange() {
  const { user, logout } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  if (!user?.mustChangePassword) return null;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const next = toEnglishDigits(password.trim());
    if (next.length < 6) {
      setError('كلمة المرور لازم تكون 6 حروف أو أرقام على الأقل.');
      return;
    }
    if (next !== toEnglishDigits(confirm.trim())) {
      setError('كلمتين المرور ما متطابقات.');
      return;
    }
    setSaving(true);
    try {
      // The account reloads after this (USER_UPDATED) and the screen closes
      const { error: updErr } = await supabase.auth.updateUser({
        password: next,
        data: { must_change_password: false },
      });
      if (updErr) throw updErr;
    } catch (err) {
      const msg = String(err?.message || '');
      if (/different from the old password|same_password/i.test(msg) || err?.code === 'same_password') {
        setError('اختار كلمة مرور غير المؤقتة.');
      } else if (/weak|at least/i.test(msg)) {
        setError('كلمة المرور ضعيفة، جرّب أطول شوية.');
      } else {
        setError('ما قدرنا نحفظ كلمة المرور. اتأكد من النت وجرّب تاني.');
      }
    } finally {
      setSaving(false);
    }
  };

  const input = { width: '100%', padding: '12px 14px', borderRadius: '12px', border: '1.5px solid #F0E1CC', fontSize: '15px', direction: 'ltr', textAlign: 'left', background: '#FFFBF5' };

  return (
    <div
      role="dialog"
      aria-modal="true"
      style={{ position: 'fixed', inset: 0, zIndex: 2000, background: 'rgba(27,19,13,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
    >
      <form
        onSubmit={submit}
        dir="rtl"
        style={{ background: '#fff', borderRadius: '24px', padding: '24px', width: '100%', maxWidth: '400px', textAlign: 'right', fontFamily: "'Cairo', sans-serif", display: 'flex', flexDirection: 'column', gap: '12px' }}
      >
        <h3 style={{ fontSize: '19px', fontWeight: 900, color: '#1B130D', margin: 0 }}>🔒 اعمل كلمة مرور جديدة</h3>
        <p style={{ fontSize: '14px', color: '#6B5C4F', margin: 0, lineHeight: 1.8 }}>
          دخلت بكلمة مرور مؤقتة. اختار كلمة مرور جديدة تتذكرها، عشان تدخل بيها بعد كدا.
        </p>
        <input id="new-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="كلمة المرور الجديدة" style={input} required />
        <input id="new-password-confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="اكتبها تاني" style={input} required />
        {error && <p style={{ color: '#B91C1C', fontSize: '13px', fontWeight: 700, margin: 0 }}>{error}</p>}
        <button
          type="submit"
          disabled={saving}
          style={{ width: '100%', padding: '13px', borderRadius: '14px', border: 'none', background: '#F3760C', color: '#fff', fontWeight: 800, fontSize: '15px', cursor: 'pointer', opacity: saving ? 0.6 : 1 }}
        >
          {saving ? 'جاري الحفظ...' : 'احفظ كلمة المرور'}
        </button>
        <button type="button" onClick={() => logout()} style={{ background: 'none', border: 'none', color: '#6B5C4F', fontSize: '13px', cursor: 'pointer' }}>
          تسجيل الخروج
        </button>
      </form>
    </div>
  );
}
