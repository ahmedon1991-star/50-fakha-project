// Supabase returns its sign-up, password and email errors in English. This
// turns the ones customers actually meet into Arabic; anything unknown falls
// back to the caller's own Arabic message.
const BY_CODE = {
  weak_password: 'كلمة المرور ضعيفة: يجب أن تكون 6 أحرف أو أرقام على الأقل',
  same_password: 'كلمة المرور الجديدة يجب أن تختلف عن القديمة',
  email_address_invalid: 'البريد الإلكتروني غير صحيح، تأكد من كتابته',
  validation_failed: 'البيانات غير صحيحة، راجعها وحاول مرة أخرى',
  user_already_exists: 'هذا البريد الإلكتروني مسجل بالفعل لحساب آخر 🚫',
  email_exists: 'هذا البريد الإلكتروني مسجل بالفعل لحساب آخر 🚫',
  phone_exists: 'رقم الهاتف هذا مسجل بالفعل لحساب آخر 🚫',
  over_email_send_rate_limit: 'محاولات كثيرة، انتظر قليلاً ثم حاول مرة أخرى',
  over_sms_send_rate_limit: 'محاولات كثيرة، انتظر قليلاً ثم حاول مرة أخرى',
  over_request_rate_limit: 'محاولات كثيرة، انتظر قليلاً ثم حاول مرة أخرى',
  otp_expired: 'رمز التأكيد غير صحيح أو انتهت صلاحيته',
  sms_send_failed: 'تعذر إرسال رسالة التأكيد إلى هذا الرقم، حاول لاحقاً',
  phone_provider_disabled: 'تغيير رقم الهاتف غير متاح حالياً، تواصل معنا لتغييره',
  email_provider_disabled: 'تغيير البريد الإلكتروني غير متاح حالياً، تواصل معنا',
  reauthentication_needed: 'لأمان حسابك سجّل الخروج ثم الدخول مرة أخرى وأعد المحاولة',
  session_not_found: 'انتهت جلستك، سجّل الدخول مرة أخرى',
};

const BY_MESSAGE = [
  [/password should be at least|password is too short/i, BY_CODE.weak_password],
  [/should be different from the old password/i, BY_CODE.same_password],
  [/unable to validate email|invalid format|email address .* is invalid/i, BY_CODE.email_address_invalid],
  [/already registered|already exists/i, BY_CODE.user_already_exists],
  [/rate limit|too many requests|security purposes, you can only request/i, BY_CODE.over_request_rate_limit],
  [/token has expired|otp .*(expired|invalid)|invalid otp/i, BY_CODE.otp_expired],
  [/unsupported phone provider|phone provider|sms provider/i, BY_CODE.phone_provider_disabled],
  [/failed to fetch|network ?error|load failed/i, 'تعذر الاتصال بالإنترنت، تأكد من الشبكة وحاول مرة أخرى'],
];

export function authErrorMessage(err, fallback) {
  if (err?.code && BY_CODE[err.code]) return BY_CODE[err.code];
  const message = String(err?.message || '');
  for (const [pattern, arabic] of BY_MESSAGE) {
    if (pattern.test(message)) return arabic;
  }
  // Our own errors are already Arabic: keep them as they are.
  if (/[؀-ۿ]/.test(message)) return message;
  return fallback;
}
