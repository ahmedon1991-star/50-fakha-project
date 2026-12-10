import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useBranch } from '../context/BranchContext';

// Public page (Google Play asks for one): how to delete a 50 Fakha account,
// with or without the app, and what is deleted or kept.
export default function DeleteAccountPage() {
  const { user } = useAuth();
  const { branch, branches } = useBranch();
  const contact = branch || branches[0] || null;
  const email = contact?.contact_email || '';
  const phone = String(contact?.whatsapp_phone || contact?.contact_phone || '').replace(/[^\d+]/g, '');
  const waPhone = phone.replace(/^\+/, '').replace(/^0/, '249');
  const request = 'أرغب في حذف حسابي في 50 فاكهة. البريد الإلكتروني أو رقم الهاتف المسجل: ';

  return (
    <div className="flex-1 bg-slate-50 py-12 px-4 sm:px-6 lg:px-8 text-right" dir="rtl">
      <div className="max-w-3xl mx-auto bg-white p-8 sm:p-12 rounded-3xl shadow-sm border border-slate-100 space-y-6">
        <div className="border-b pb-6 text-center sm:text-right">
          <span className="text-5xl">🗑️</span>
          <h1 className="text-3xl font-black text-slate-900 mt-4">حذف الحساب — 50 فاكهة</h1>
          <p className="text-slate-500 text-sm mt-1.5">تطبيق وموقع 50 فاكهة لطلب العصائر والحلويات</p>
        </div>

        <h2 className="text-xl font-extrabold text-slate-800">١. من التطبيق أو الموقع (فوري)</h2>
        <ol className="list-decimal list-inside mr-4 space-y-2 text-slate-600">
          <li>سجّل الدخول لحسابك.</li>
          <li>افتح صفحة «ملفي الشخصي» (من القائمة).</li>
          <li>اضغط «تعديل ملفي الشخصي»، وبعدها «حذف الحساب نهائياً».</li>
          <li>اكتب كلمة «حذف» للتأكيد.</li>
        </ol>
        <Link
          to={user ? '/profile' : '/login'}
          className="inline-block bg-rose-600 text-white font-bold px-5 py-3 rounded-xl"
        >
          {user ? 'افتح حسابي واحذفه' : 'سجّل الدخول لحذف حسابك'}
        </Link>

        <h2 className="text-xl font-extrabold text-slate-800 pt-2">٢. بدون الدخول للتطبيق</h2>
        <p className="text-slate-600">
          أرسل لنا طلب الحذف من نفس البريد الإلكتروني أو رقم الهاتف المسجل في حسابك، ونحذفه خلال ٧ أيام ونرد عليك بالتأكيد.
        </p>
        <div className="flex flex-wrap gap-3">
          {email && (
            <a
              href={`mailto:${email}?subject=${encodeURIComponent('طلب حذف حساب')}&body=${encodeURIComponent(request)}`}
              className="bg-slate-800 text-white font-bold px-5 py-3 rounded-xl"
            >
              ✉️ {email}
            </a>
          )}
          {waPhone && (
            <a
              href={`https://wa.me/${waPhone}?text=${encodeURIComponent(request)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-emerald-600 text-white font-bold px-5 py-3 rounded-xl"
            >
              💬 واتساب
            </a>
          )}
          {!email && !waPhone && (
            <span className="text-slate-500">تواصل مع فرعك على رقم الواتساب المكتوب في التطبيق أو الموقع.</span>
          )}
        </div>

        <h2 className="text-xl font-extrabold text-slate-800 pt-2">٣. ما يُحذف وما يبقى</h2>
        <ul className="list-disc list-inside mr-4 space-y-2 text-slate-600">
          <li><strong>يُحذف فوراً:</strong> بيانات الدخول (البريد الإلكتروني وكلمة المرور) والملف الشخصي (الاسم، الهاتف، تاريخ الميلاد، الجنس، الفرع المختار) ورمز الإشعارات.</li>
          <li><strong>يبقى لدى المتجر:</strong> سجل الطلبات السابقة (رقم الطلب، الأصناف، المبلغ، رقم الهاتف وعنوان التوصيل) لأغراض الحسابات، ولضمان عدم تكرار عروض الطلب الأول لنفس رقم الهاتف.</li>
          <li><strong>إشعارات التحويل البنكي:</strong> تُحذف تلقائياً بعد انتهاء يوم توصيل الطلب، أو بعد ٧ أيام إذا أُلغي الطلب أو لم يكتمل.</li>
        </ul>

        <div className="border-t pt-6 text-sm text-slate-500">
          لمزيد من التفاصيل راجع <Link to="/privacy" className="text-orange-700 font-bold underline">سياسة الخصوصية</Link>.
        </div>
      </div>
    </div>
  );
}
