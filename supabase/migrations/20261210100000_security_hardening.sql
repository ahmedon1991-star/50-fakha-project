-- مراجعة الثغرات — ديسمبر 2026
--  1) مخزن الصور العام: صور فقط وبحد 5 ميقا، ومخزن الإيصالات 3 ميقا
--  2) فحص الطلب الجديد في السيرفر: الإيصال، حد الطلبات، وتاريخ الطلب
--  3) منع تكرار رقم الهاتف بين الحسابات
--  4) تثبيت search_path لدالة is_admin والدوال المرتبطة بالإشعار
--  5) حذف المشغّل المكرر لإشعار الأدمن
begin;

-- 1) المخازن. أي عميل مسجّل يقدر يرفع في product-images/receipts (للنسخة القديمة
--    من التطبيق)، والمخزن كان يقبل أي ملف بأي حجم.
update storage.buckets
   set file_size_limit = 5242880,
       allowed_mime_types = array['image/*']
 where id = 'product-images';

update storage.buckets
   set file_size_limit = 3145728
 where id = 'receipts';

-- 2) فحص كل طلب جديد من العميل، قبل حساب السعر.
--    المشغّلات تعمل بالترتيب الأبجدي: block_old_app_orders ثم check_new_order
--    ثم ensure_unique_order_number ثم price_new_order.
create or replace function public.check_new_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_receipt text := nullif(btrim(coalesce(new.transfer_receipt, '')), '');
begin
  -- طلبات لوحة سوبابيس أو مفتاح الخدمة (بدون مستخدم) لا تُفحص
  if v_uid is null then
    return new;
  end if;

  -- تاريخ الطلب يحدده السيرفر، لا العميل
  new.created_at := now();

  -- الإيصال: مسار صورة رفعها هذا العميل نفسه في مخزن الإيصالات الخاص،
  -- وغير مستخدمة في طلب آخر. لا روابط خارجية.
  if v_receipt is not null then
    if v_receipt ~* '^[a-z]+:'
       or split_part(v_receipt, '/', 1) <> v_uid::text
       or not exists (
         select 1 from storage.objects o
          where o.bucket_id = 'receipts' and o.name = v_receipt
       )
    then
      raise exception 'إيصال التحويل غير صالح، يرجى إرفاق صورة الإيصال مرة أخرى';
    end if;
    if exists (select 1 from public.orders o where o.transfer_receipt = v_receipt) then
      raise exception 'هذا الإيصال مستخدم في طلب سابق، يرجى إرفاق إيصال التحويل الجديد';
    end if;
  end if;

  -- حد الطلبات: 3 طلبات قيد الانتظار كحد أقصى، وطلب واحد في الدقيقة
  if (select count(*) from public.orders o
       where o.user_id = v_uid and o.status = 'قيد الانتظار') >= 3 then
    raise exception 'لديك 3 طلبات قيد الانتظار بالفعل، يرجى انتظار قبولها قبل إرسال طلب جديد';
  end if;
  if exists (select 1 from public.orders o
              where o.user_id = v_uid and o.created_at > now() - interval '1 minute') then
    raise exception 'تم إرسال طلب قبل أقل من دقيقة، يرجى الانتظار قليلاً ثم المحاولة مرة أخرى';
  end if;

  return new;
end;
$$;
revoke all on function public.check_new_order() from public, anon, authenticated;

drop trigger if exists check_new_order on public.orders;
create trigger check_new_order
  before insert on public.orders
  for each row execute function public.check_new_order();

create index if not exists orders_transfer_receipt_idx
  on public.orders (transfer_receipt)
  where transfer_receipt is not null and transfer_receipt <> '';
create index if not exists orders_user_status_idx
  on public.orders (user_id, status);

-- 3) رقم الهاتف: لا يتكرر بين حسابين (آخر 9 أرقام، فـ 0912345678 و+249912345678 نفس الرقم).
--    يُفحص عند إنشاء الحساب وعند تغيير الرقم فقط، فالحسابات القديمة لا تتأثر.
create or replace function public.check_profile_phone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_digits text := right(regexp_replace(coalesce(new.phone, ''), '\D', '', 'g'), 9);
begin
  if length(v_digits) < 9 then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.phone is not distinct from old.phone then
    return new;
  end if;
  if exists (
    select 1 from public.profiles p
     where p.id <> new.id
       and right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 9) = v_digits
  ) then
    raise exception 'رقم الهاتف هذا مسجل بالفعل لحساب آخر 🚫';
  end if;
  return new;
end;
$$;
revoke all on function public.check_profile_phone() from public, anon, authenticated;

drop trigger if exists check_profile_phone on public.profiles;
create trigger check_profile_phone
  before insert or update of phone on public.profiles
  for each row execute function public.check_profile_phone();

-- فحص التسجيل يقارن بنفس الطريقة (آخر 9 أرقام)
create or replace function public.phone_exists(p_phone text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) >= 9
     and exists (
       select 1 from public.profiles
       where right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9)
           = right(regexp_replace(p_phone, '\D', '', 'g'), 9)
     );
$$;
revoke all on function public.phone_exists(text) from public;
grant execute on function public.phone_exists(text) to anon, authenticated;

-- 4) search_path ثابت لدوال security definer
alter function public.is_admin() set search_path = public;

-- 5) مشغّلان كانا يرسلان نفس الطلب لدالة إشعار الأدمن. يبقى on_order_created فقط.
drop trigger if exists on_new_order_notify on public.orders;
drop function if exists public.notify_admin_on_new_order();
do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'handle_new_order_webhook') then
    execute 'alter function public.handle_new_order_webhook() set search_path = public';
  end if;
end $$;

commit;

-- النتيجة: كل القيم لازم تكون true
select
  (select file_size_limit = 5242880 and allowed_mime_types = array['image/*']
     from storage.buckets where id = 'product-images') as images_limited,
  (select file_size_limit = 3145728 from storage.buckets where id = 'receipts') as receipts_limited,
  exists (select 1 from pg_trigger where tgname = 'check_new_order') as order_checks,
  exists (select 1 from pg_trigger where tgname = 'check_profile_phone') as phone_unique,
  not exists (select 1 from pg_trigger where tgname = 'on_new_order_notify') as single_notify;
