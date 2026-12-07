-- ═══════════ الأقسام، أرقام الطلبات، وأرقام الهواتف — 50 فاكهة ═══════════
begin;

-- 1) تغيير اسم القسم ينقل منتجاته للاسم الجديد (المنتجات تحفظ القسم بالاسم)
create or replace function public.sync_category_name()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.name is distinct from old.name then
    update public.products set category = new.name where category = old.name;
  end if;
  return new;
end;
$$;
revoke all on function public.sync_category_name() from public, anon, authenticated;

drop trigger if exists sync_category_name on public.categories;
create trigger sync_category_name
  after update of name on public.categories
  for each row execute function public.sync_category_name();

-- 2) منع حذف قسم فيه منتجات (كانت المنتجات تختفي من قوائم الأقسام)
create or replace function public.prevent_delete_used_category()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.products where category = old.name;
  if v_count > 0 then
    raise exception 'لا يمكن حذف القسم "%" لأن فيه % منتج. انقل المنتجات لقسم آخر أولاً.', old.name, v_count;
  end if;
  return old;
end;
$$;
revoke all on function public.prevent_delete_used_category() from public, anon, authenticated;

drop trigger if exists prevent_delete_used_category on public.categories;
create trigger prevent_delete_used_category
  before delete on public.categories
  for each row execute function public.prevent_delete_used_category();

-- 3) رقم الطلب لا يتكرر: إذا كان الرقم المرسل مستخدماً، يُعطى الطلب رقماً جديداً
create or replace function public.ensure_unique_order_number()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  while new.order_number is null
     or exists (select 1 from public.orders where order_number = new.order_number) loop
    new.order_number := (10000000 + floor(random() * 90000000))::bigint::text;
  end loop;
  return new;
end;
$$;
revoke all on function public.ensure_unique_order_number() from public, anon, authenticated;

drop trigger if exists ensure_unique_order_number on public.orders;
create trigger ensure_unique_order_number
  before insert on public.orders
  for each row execute function public.ensure_unique_order_number();

-- فهرس لرقم الطلب: فريد إذا لم توجد أرقام مكررة قديمة، وإلا فهرس عادي للسرعة
do $$
begin
  if exists (
    select 1 from public.orders
    where order_number is not null
    group by order_number having count(*) > 1
  ) then
    create index if not exists orders_order_number_idx on public.orders (order_number);
  else
    create unique index if not exists orders_order_number_key on public.orders (order_number);
  end if;
end $$;

-- 4) فحص رقم الهاتف عند التسجيل يقارن الأرقام فقط (بدون مسافات أو علامة +)
create or replace function public.phone_exists(p_phone text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) >= 8
     and exists (
       select 1 from public.profiles
       where regexp_replace(coalesce(phone, ''), '\D', '', 'g')
           = regexp_replace(p_phone, '\D', '', 'g')
     );
$$;
revoke all on function public.phone_exists(text) from public;
grant execute on function public.phone_exists(text) to anon, authenticated;

commit;

-- النتيجة: نوع فهرس رقم الطلب
select indexname, indexdef
from pg_indexes
where schemaname = 'public' and tablename = 'orders' and indexname like 'orders_order_number%';
