-- ═══════════ إيصالات التحويل البنكي في مكان خاص — 50 فاكهة ═══════════
-- كانت الإيصالات تُرفع إلى product-images (bucket عام): أي شخص يقدر يعرض
-- قائمة الملفات ويفتح إيصالات العملاء. الآن تُرفع إلى bucket خاص اسمه receipts،
-- كل عميل في مجلد باسم رقم حسابه (user id)، ويفتحها هو والأدمن فقط بروابط مؤقتة.
begin;

-- 1) bucket خاص للإيصالات: صور فقط، 10 ميجا كحد أقصى
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 10485760, array['image/*'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 2) العميل يرفع إيصاله داخل مجلده فقط
drop policy if exists "Customers upload own receipts" on storage.objects;
create policy "Customers upload own receipts"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'receipts'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- 3) العميل يفتح إيصالاته هو فقط (لازم عشان رابط الواتساب المؤقت)
drop policy if exists "Customers read own receipts" on storage.objects;
create policy "Customers read own receipts"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'receipts'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- 4) الأدمن يفتح ويحذف كل الإيصالات
drop policy if exists "Admins manage receipts" on storage.objects;
create policy "Admins manage receipts"
  on storage.objects for all to authenticated
  using (bucket_id = 'receipts' and public.is_admin())
  with check (bucket_id = 'receipts' and public.is_admin());

-- 5) منع عرض قائمة ملفات product-images للجميع.
-- صور المنتجات تظل تفتح عادي من روابطها العامة (bucket عام لا يحتاج سياسة قراءة)،
-- والأدمن عنده صلاحية كاملة من سياسة "Admin Manage Access".
drop policy if exists "Public Access" on storage.objects;
drop policy if exists "Public Read Access" on storage.objects;

-- سياسة "Customers upload receipts only" على product-images تبقى مؤقتاً
-- لأن نسخة التطبيق (APK) القديمة ما زالت ترفع الإيصالات هناك.

commit;
