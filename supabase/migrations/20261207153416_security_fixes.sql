-- ═══════════ إصلاحات أمان عاجلة — 50 فاكهة ═══════════
begin;

-- 1) منع أي عميل من جعل نفسه أدمن
create or replace function public.protect_is_admin()
returns trigger
language plpgsql
as $$
begin
  -- الطلبات القادمة من التطبيق تعمل بصلاحية anon أو authenticated
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.is_admin := false;
    elsif new.is_admin is distinct from old.is_admin then
      raise exception 'غير مسموح بتعديل صلاحية الأدمن';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_is_admin on public.profiles;
create trigger protect_is_admin
  before insert or update on public.profiles
  for each row execute function public.protect_is_admin();

-- 2) إيقاف قراءة بيانات كل العملاء (الأسماء وأرقام الهواتف) لأي زائر
drop policy if exists "الجميع يمكنهم قراءة الملف الشخصي" on public.profiles;

-- بديل آمن لفحص "رقم الهاتف مسجل مسبقاً" في صفحة التسجيل: يرجع نعم/لا فقط
create or replace function public.phone_exists(p_phone text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where phone = p_phone);
$$;
revoke all on function public.phone_exists(text) from public;
grant execute on function public.phone_exists(text) to anon, authenticated;

-- 3) الأقسام: كان أي مستخدم مسجل يقدر يضيف/يعدل/يحذف
drop policy if exists "Allow admin to manage categories" on public.categories;

-- 4) الصور: كان أي مستخدم مسجل يقدر يحذف أو يستبدل صور المنتجات والسلايدر
drop policy if exists "Allow delete for authenticated users" on storage.objects;
drop policy if exists "Allow update for authenticated users" on storage.objects;
drop policy if exists "Allow upload for authenticated users" on storage.objects;
drop policy if exists "Authenticated Insert Access" on storage.objects;
-- العميل يرفع إيصال التحويل فقط داخل مجلد receipts (الأدمن عنده صلاحية كاملة من سياسة Admin Manage Access)
create policy "Customers upload receipts only"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = 'receipts'
  );

-- 5) الطلبات: العميل يضيف طلب جديد فقط بحالة "قيد الانتظار" ولما يكون الاستقبال مفتوح
drop policy if exists "Allow users to insert own orders" on public.orders;
drop policy if exists "أي مستخدم مسجل يضيف طلب" on public.orders;
create policy "Customers insert own pending orders"
  on public.orders for insert to authenticated
  with check (
    auth.uid() = user_id
    and status = 'قيد الانتظار'
    and coalesce(admin_cleared, false) = false
    and coalesce(archived, false) = false
    and (select accepting_orders from public.app_settings where id = 1) is not false
  );

commit;
