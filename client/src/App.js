import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { BranchProvider, useBranch } from './context/BranchContext';
import BranchPicker from './components/BranchPicker';
import Navbar from './components/Navbar';
import Footer, { MobileFooter } from './components/Footer';
import BottomNav from './components/BottomNav';
import HomePage from './pages/HomePage';
import ProductsPage from './pages/ProductsPage';
import CartPage from './pages/CartPage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import AdminDashboard from './pages/AdminDashboard';
import MemberDashboard from './pages/MemberDashboard';
import MemberOrdersPage from './pages/MemberOrdersPage';
import PrivacyPolicy from './pages/PrivacyPolicy';
import TermsConditions from './pages/TermsConditions';
import AppDownloadPage from './pages/AppDownloadPage';
import DeleteAccountPage from './pages/DeleteAccountPage';
import { IS_STORE_BUILD } from './utils/appRelease';
import UpdateBanner from './components/UpdateBanner';
import ForcePasswordChange from './components/ForcePasswordChange';
import { supabase } from './supabaseClient';

function ConfigErrorPage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#EFE3CF] font-sans" dir="rtl">
      <div className="max-w-md w-full bg-white rounded-2xl shadow-xl border border-orange-100 overflow-hidden">
        {/* Banner decoration */}
        <div className="bg-orange-500 p-6 text-center text-white">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-white bg-opacity-20 mb-3 animate-bounce">
            <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"></path>
            </svg>
          </div>
          <h2 className="text-xl font-bold tracking-wide">تنبيه: لم يتم ربط قاعدة البيانات</h2>
          <p className="text-sm text-orange-50 opacity-90 mt-1">مشروع "50 فاكهة" يتطلب إعداد مفاتيح Supabase للعمل بشكل صحيح</p>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4">
          <p className="text-sm text-slate-600 leading-relaxed text-right">
            أنت ترى هذه الرسالة لأن التطبيق لم يجد المتغيرات البيئية اللازمة للاتصال بقاعدة بيانات <strong>Supabase</strong>. يرجى اتباع الخطوات التالية لتفعيل الموقع على <strong>Render</strong>:
          </p>

          <div className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-100 text-right text-xs">
            <div className="flex items-start gap-2">
              <span className="flex items-center justify-center bg-orange-100 text-orange-700 font-bold rounded-full w-5 h-5 shrink-0 mt-0.5">١</span>
              <p className="text-slate-700">افتح لوحة تحكم <strong>Render</strong> واذهب إلى الخدمة الخاصة بهذا المشروع.</p>
            </div>
            <div className="flex items-start gap-2">
              <span className="flex items-center justify-center bg-orange-100 text-orange-700 font-bold rounded-full w-5 h-5 shrink-0 mt-0.5">٢</span>
              <p className="text-slate-700">اضغط على قسم <strong>Environment</strong> في القائمة الجانبية.</p>
            </div>
            <div className="flex items-start gap-2">
              <span className="flex items-center justify-center bg-orange-100 text-orange-700 font-bold rounded-full w-5 h-5 shrink-0 mt-0.5">٣</span>
              <p className="text-slate-700">أضف المتغيرين البيئيين التاليين وقيمهم:</p>
            </div>
          </div>

          <div className="space-y-2.5 font-mono text-xs">
            <div className="bg-slate-950 text-slate-300 p-3 rounded-lg relative group">
              <span className="text-[10px] text-slate-500 absolute left-3 top-1 select-none">KEY</span>
              <p className="pt-2 text-orange-400 select-all font-semibold">REACT_APP_SUPABASE_URL</p>
              <span className="text-[10px] text-slate-500 block border-t border-slate-800 pt-1 mt-1 select-none font-sans">VALUE</span>
              <p className="text-emerald-400 select-all overflow-x-auto whitespace-nowrap">https://bxfxwzthalglvcsbkwfo.supabase.co</p>
            </div>

            <div className="bg-slate-950 text-slate-300 p-3 rounded-lg relative group">
              <span className="text-[10px] text-slate-500 absolute left-3 top-1 select-none">KEY</span>
              <p className="pt-2 text-orange-400 select-all font-semibold">REACT_APP_SUPABASE_ANON_KEY</p>
              <span className="text-[10px] text-slate-500 block border-t border-slate-800 pt-1 mt-1 select-none font-sans">VALUE</span>
              <p className="text-emerald-400 select-all overflow-x-auto whitespace-nowrap">sb_publishable_OxBFs_W-w3CxgTSyfzeqmg_7TlVz1hu</p>
            </div>
          </div>

          <div className="text-right text-xs bg-emerald-50 text-emerald-800 p-3 rounded-xl border border-emerald-100">
            <strong>ملاحظة هامة:</strong> بعد حفظ المتغيرات في Render، سيقوم الموقع بإعادة بناء ونشر نفسه تلقائياً (Rebuild & Deploy) ومباشرة سيعمل الرابط دون أي مشاكل.
          </div>

          <button 
            onClick={() => window.location.reload()} 
            className="w-full py-2.5 bg-orange-500 hover:bg-orange-600 active:bg-orange-700 text-white rounded-xl font-medium transition-all shadow-md shadow-orange-100 focus:outline-none focus:ring-2 focus:ring-orange-400 focus:ring-offset-2 text-sm text-center block"
          >
            تحديث الصفحة بعد الحفظ
          </button>
        </div>
      </div>
    </div>
  );
}

function AdminRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex-1 min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="animate-spin rounded-full h-10 w-10 border-4 border-emerald-600 border-t-transparent"></div>
      </div>
    );
  }
  return user?.isAdmin ? children : <Navigate to="/login" />;
}

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex-1 min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="animate-spin rounded-full h-10 w-10 border-4 border-emerald-600 border-t-transparent"></div>
      </div>
    );
  }
  return user ? children : <Navigate to="/login" />;
}

// The first time the app opens (and there is more than one branch) the
// customer chooses a branch, except on the admin and information pages.
function FirstBranchChoice() {
  const { needsChoice } = useBranch();
  const { pathname } = useLocation();
  if (!needsChoice || /^\/(admin|privacy|terms|app|delete-account)/.test(pathname)) return null;
  return <BranchPicker mode="first" />;
}

function AppContent() {
  const { user, loading } = useAuth();

  const userId = user?.id;

  // Push notifications: set up once per signed-in user. The listeners are
  // removed when the user changes or signs out; they used to pile up on every
  // update of the user, so each notification was handled several times.
  useEffect(() => {
    if (!userId) return;
    if (!Capacitor.isNativePlatform()) return;

    let cancelled = false;
    const listenerHandles = [];
    const addListener = async (eventName, handler) => {
      const handle = await PushNotifications.addListener(eventName, handler);
      if (cancelled) handle.remove();
      else listenerHandles.push(handle);
    };

    const setupPushNotifications = async () => {
      try {
        let permStatus = await PushNotifications.checkPermissions();
        if (permStatus.receive === 'prompt') {
          permStatus = await PushNotifications.requestPermissions();
        }
        if (permStatus.receive !== 'granted') {
          console.warn('Push permission not granted');
          return;
        }

        // ── إنشاء قناة إشعارات Android بأعلى أولوية وصوت ──────────────
        // MainActivity ينشئ نفس القناة عند فتح التطبيق؛ هذا احتياط بنفس الإعدادات.
        if (Capacitor.getPlatform() === 'android') {
          await PushNotifications.createChannel({
            id: 'new_orders',
            name: 'طلبات جديدة',
            description: 'تنبيهات الطلبات الجديدة للمسؤول',
            importance: 5,        // IMPORTANCE_HIGH
            visibility: 1,        // PUBLIC
            sound: 'app_alarm.wav',
            vibration: true,
            lights: true,
            lightColor: '#FF4500',
          });
          console.log('Android notification channel "new_orders" created ✅');
        }

        if (cancelled) return;

        // Listeners first, then register(), so the token event can't be missed
        await addListener('registration', async (token) => {
          console.log('FCM registration success');
          const { error } = await supabase
            .from('profiles')
            .update({ fcm_token: token.value })
            .eq('id', userId);
          if (error) {
            console.error('Error updating fcm_token in Supabase:', error);
          }
        });

        await addListener('registrationError', (error) => {
          console.error('FCM registration error:', error);
        });

        // عند وصول إشعار FCM والتطبيق مفتوح — أرسل حدثاً لـ AdminDashboard
        await addListener('pushNotificationReceived', (notification) => {
          console.log('FCM Notification received in foreground:', notification);
          // أرسل حدثاً عاماً يُمكن AdminDashboard من الاستجابة له
          window.dispatchEvent(new CustomEvent('fcm-new-order', {
            detail: notification.data
          }));
        });

        // عند نقر الأدمن على الإشعار الأصيل — أوقف الإنذار فوراً
        await addListener('pushNotificationActionPerformed', (action) => {
          console.log('FCM Action performed (notification tapped):', action);
          // أرسل حدثاً لإيقاف الإنذار عند النقر على الإشعار
          window.dispatchEvent(new CustomEvent('fcm-notification-tapped', {
            detail: action.notification?.data
          }));
        });

        if (cancelled) return;
        await PushNotifications.register();
      } catch (err) {
        console.warn('FCM registration skipped or not supported:', err);
      }
    };

    setupPushNotifications();

    return () => {
      cancelled = true;
      listenerHandles.forEach(handle => handle.remove());
    };
  }, [userId]);
  
  // Array of admin-only emails that should never see the storefront
  const ADMIN_ONLY_EMAILS = ['admin@50fakha.com'];
  const isAdminOnly = user?.isAdmin && ADMIN_ONLY_EMAILS.includes(user?.email?.toLowerCase());

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="animate-spin rounded-full h-10 w-10 border-4 border-emerald-600 border-t-transparent"></div>
      </div>
    );
  }

  if (isAdminOnly) {
    return (
      <div className="min-h-screen flex flex-col" style={{ background: '#EFE3CF' }}>
        {!IS_STORE_BUILD && <UpdateBanner />}
      <ForcePasswordChange />
        <div className="flex-grow flex flex-col">
          <Routes>
            <Route path="/admin" element={<AdminRoute><AdminDashboard /></AdminRoute>} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </Routes>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col" style={{ background: '#EFE3CF' }}>
      {/* New Android app version available — app only */}
      {!IS_STORE_BUILD && <UpdateBanner />}
      <ForcePasswordChange />
      {/* Navbar — visible on all screens */}
      <Navbar />
      <FirstBranchChoice />
      <div className="flex-grow flex flex-col">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/products" element={<ProductsPage />} />
          <Route path="/cart" element={<CartPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/admin" element={<AdminRoute><AdminDashboard /></AdminRoute>} />
          <Route path="/profile" element={<ProtectedRoute><MemberDashboard /></ProtectedRoute>} />
          <Route path="/orders" element={<ProtectedRoute><MemberOrdersPage /></ProtectedRoute>} />
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/terms" element={<TermsConditions />} />
          <Route path="/app" element={IS_STORE_BUILD ? <Navigate to="/" replace /> : <AppDownloadPage />} />
          <Route path="/delete-account" element={<DeleteAccountPage />} />
        </Routes>
      </div>
      {/* Footer — desktop only */}
      <div className="hidden md:block">
        <Footer />
      </div>
      {/* Address and legal links — mobile only, above the bottom nav's space */}
      <MobileFooter />
      {/* Bottom Nav — mobile only */}
      <BottomNav />
    </div>
  );
}

function App() {
  useEffect(() => {
    // Prevent service worker caching conflicts inside Capacitor Android/iOS wrappers
    const isCapacitor = window.hasOwnProperty('Capacitor') || 
                        window.Capacitor || 
                        navigator.userAgent.includes('Capacitor') || 
                        window.location.href.startsWith('capacitor:');

    if (isCapacitor && 'serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then(registrations => {
        for (let reg of registrations) {
          reg.unregister().then(() => {
            console.log('SW unregistered inside Capacitor context.');
          });
        }
      });
    }
  }, []);

  if (!supabase) {
    return <ConfigErrorPage />;
  }

  return (
    <AuthProvider>
      <BranchProvider>
        <CartProvider>
          <BrowserRouter>
            <AppContent />
          </BrowserRouter>
        </CartProvider>
      </BranchProvider>
    </AuthProvider>
  );
}
export default App;

