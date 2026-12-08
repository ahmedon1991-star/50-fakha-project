import { useEffect } from 'react';
import { APK_DOWNLOAD_URL } from '../utils/appRelease';

// Short link to share (e.g. on WhatsApp): <site>/app starts the download of
// the latest Android app and explains how to install it.
export default function AppDownloadPage() {
  useEffect(() => {
    const t = setTimeout(() => { window.location.href = APK_DOWNLOAD_URL; }, 600);
    return () => clearTimeout(t);
  }, []);

  const step = { display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '14px', color: '#1B130D', lineHeight: 1.7 };
  const num = {
    flexShrink: 0, width: '26px', height: '26px', borderRadius: '50%', background: '#F3760C', color: 'white',
    display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '13px',
  };

  return (
    <div className="flex-1 flex items-start justify-center p-6 pb-8" dir="rtl" style={{ fontFamily: "'Tajawal', sans-serif" }}>
      <div style={{ background: '#FFF7EC', border: '1px solid #F0E1CC', borderRadius: '26px', padding: '28px 22px', maxWidth: '440px', width: '100%' }}>
        <div style={{ textAlign: 'center', marginBottom: '20px' }}>
          <img src="/logo192.png" alt="50 فاكهة" style={{ width: '72px', height: '72px', borderRadius: '18px', margin: '0 auto' }} />
          <h1 style={{ fontFamily: "'Cairo', sans-serif", fontSize: '21px', fontWeight: 800, color: '#1B130D', marginTop: '12px' }}>
            تطبيق 50 فاكهة لأندرويد
          </h1>
          <p style={{ color: '#6B5C4F', fontSize: '13px', marginTop: '4px' }}>التحميل يبدأ تلقائياً… لو ما بدأ اضغط الزر تحت</p>
        </div>

        <a
          href={APK_DOWNLOAD_URL}
          style={{ display: 'block', textAlign: 'center', background: '#F3760C', color: 'white', fontWeight: 800, fontSize: '16px', padding: '14px', borderRadius: '16px', textDecoration: 'none', marginBottom: '22px' }}
        >
          ⬇️ تحميل التطبيق
        </a>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={step}><span style={num}>1</span><span>لو عندك <strong>نسخة قديمة</strong> من التطبيق: احذفها أولاً (اضغط مطولاً على أيقونتها ← إلغاء التثبيت). هذا مرة واحدة فقط.</span></div>
          <div style={step}><span style={num}>2</span><span>افتح الملف <strong dir="ltr" style={{ unicodeBidi: 'isolate' }}>50-fakha.apk</strong> بعد ما يكمل التحميل.</span></div>
          <div style={step}><span style={num}>3</span><span>لو الهاتف طلب السماح بالتثبيت من مصادر غير معروفة: اضغط <strong>الإعدادات</strong> وفعّل <strong>السماح من هذا المصدر</strong>، ثم ارجع وثبّت.</span></div>
          <div style={step}><span style={num}>4</span><span>سجّل دخولك بنفس البريد وكلمة المرور. التحديثات الجاية تتثبت فوق التطبيق مباشرة.</span></div>
        </div>
      </div>
    </div>
  );
}
