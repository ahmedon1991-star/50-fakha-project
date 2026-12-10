// The cart shows the reason an order failed. Messages the database raises on
// purpose (item no longer available, old app version) are Arabic already and
// pass through; the English ones Supabase produces get an Arabic explanation.
export function orderErrorMessage(err) {
  const message = String(err?.message || '');
  if (/[؀-ۿ]/.test(message)) return message;

  // The insert rule refuses the order: ordering was closed after the page
  // opened, or the sign-in expired.
  if (err?.code === '42501' || /row-level security/i.test(message)) {
    return 'تعذر إرسال الطلب: ربما أُغلق استقبال الطلبات الآن، أو انتهت جلستك. حدّث الصفحة أو سجّل الدخول مرة أخرى ثم حاول.';
  }
  if (/failed to fetch|network ?error|load failed|fetch failed/i.test(message)) {
    return 'تعذر الاتصال بالإنترنت، تأكد من الشبكة وحاول مرة أخرى. لم يُرسل الطلب.';
  }
  if (/payload too large|maximum allowed size|exceeded the maximum/i.test(message)) {
    return 'صورة إشعار التحويل كبيرة جداً، اختر صورة أصغر وحاول مرة أخرى.';
  }
  if (/mime type|invalid_mime_type|not supported/i.test(message)) {
    return 'نوع ملف إشعار التحويل غير مدعوم، أرسل صورة (JPG أو PNG).';
  }
  return 'حدث خطأ أثناء إتمام الطلب، حاول مرة أخرى';
}

// Image uploads in the admin dashboard (products, slider). The image store
// takes images only, up to 5 MB.
export function imageUploadErrorMessage(err) {
  const message = String(err?.message || '');
  if (/[؀-ۿ]/.test(message)) return message;
  if (/payload too large|maximum allowed size|exceeded the maximum/i.test(message)) {
    return 'الصورة أكبر من 5 ميقا، اختر صورة أصغر';
  }
  if (/mime type|invalid_mime_type|not supported/i.test(message)) {
    return 'نوع الملف غير مدعوم، اختر صورة (JPG أو PNG أو WEBP)';
  }
  if (/failed to fetch|network ?error|load failed|fetch failed/i.test(message)) {
    return 'تعذر الاتصال بالإنترنت، تأكد من الشبكة وحاول مرة أخرى';
  }
  return 'حدث خطأ أثناء رفع الصورة، حاول مرة أخرى';
}
