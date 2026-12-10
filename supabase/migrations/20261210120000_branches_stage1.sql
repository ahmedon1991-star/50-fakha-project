-- مشروع الفروع — المرحلة ١: قاعدة البيانات
--  * جدول الفروع، وفرع دنقلا فقط (بقية الفروع ينشئها المالك من صفحته).
--  * ربط المنتجات والأقسام والطلبات والعملاء والأدمن بالفروع، وكل الموجود يتحسب لدنقلا.
--  * حساب المالك، وأدمن كل فرع.
--  * نسخ المنيو من فرع لفرع (للاستخدام من صفحة المالك لاحقاً).
--  * إعدادات دنقلا في app_settings تتنسخ تلقائياً لجدول الفروع، عشان التطبيق الحالي يفضل شغال.
--  * حذف الصلاحيات القديمة المكررة.
-- العملاء ما بيحسوا بأي تغيير: كل القيم الافتراضية بتشير لدنقلا.
begin;

-- ١) الفروع
create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z]{2,4}$'),
  name text not null unique check (btrim(name) <> ''),
  active boolean not null default true,
  accepting_orders boolean not null default false,
  sort_order integer not null default 0,
  country text not null default 'السودان',
  state text not null default '',
  city text not null default '',
  address text not null default '',
  maps_url text not null default '',
  lat double precision,
  lng double precision,
  whatsapp_phone text not null default '',
  contact_phone text not null default '',
  contact_email text not null default '',
  bank_name text not null default '',
  bank_account text not null default '',
  bank_holder_name text not null default '',
  delivery_fee integer not null default 0 check (delivery_fee >= 0),
  delivery_offer_enabled boolean not null default false,
  slider_images jsonb not null default '[]'::jsonb,
  campaign_active boolean not null default false,
  campaign_title text not null default '',
  campaign_marquee_text text not null default '',
  campaign_discount_percentage integer not null default 0 check (campaign_discount_percentage between 0 and 100),
  campaign_free_delivery boolean not null default false,
  campaign_start_date timestamptz,
  campaign_end_date timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- دنقلا بمعرّف ثابت، ومنقولة إعداداتها من app_settings (السجل 1 للطلبات والبنك والحملة، والسجل 2 للتواصل والسلايدر)
insert into public.branches (
  id, code, name, sort_order, state, city,
  accepting_orders, whatsapp_phone, bank_name, bank_account, bank_holder_name, delivery_fee, delivery_offer_enabled,
  campaign_active, campaign_title, campaign_marquee_text, campaign_discount_percentage, campaign_free_delivery,
  campaign_start_date, campaign_end_date
)
select 'd0000000-0000-4000-8000-000000000001', 'DG', 'دنقلا', 1, 'الولاية الشمالية', 'دنقلا',
       coalesce(s.accepting_orders, false), coalesce(s.whatsapp_phone, ''), coalesce(s.bank_name, ''),
       coalesce(s.bank_account, ''), coalesce(s.bank_holder_name, ''), coalesce(s.delivery_fee, 0), true,
       coalesce(s.campaign_active, false), coalesce(s.campaign_title, ''), coalesce(s.campaign_marquee_text, ''),
       coalesce(s.campaign_discount_percentage, 0), coalesce(s.campaign_free_delivery, false),
       s.campaign_start_date, s.campaign_end_date
  from (select 1) one
  left join public.app_settings s on s.id = 1
on conflict (id) do nothing;

update public.branches b
   set contact_phone = coalesce(s.whatsapp_phone, ''),
       contact_email = coalesce(s.bank_name, ''),
       slider_images = case when coalesce(s.bank_account, '') ~ '^\s*\[' then s.bank_account::jsonb else '[]'::jsonb end
  from public.app_settings s
 where s.id = 2 and b.id = 'd0000000-0000-4000-8000-000000000001';

-- ٢) ربط الجداول بالفروع. القيمة الافتراضية دنقلا، عشان التطبيق الحالي يفضل شغال زي ما هو.
alter table public.products
  add column if not exists branch_id uuid not null default 'd0000000-0000-4000-8000-000000000001'
    references public.branches(id) on delete cascade;
alter table public.categories
  add column if not exists branch_id uuid not null default 'd0000000-0000-4000-8000-000000000001'
    references public.branches(id) on delete cascade;
alter table public.orders
  add column if not exists branch_id uuid not null default 'd0000000-0000-4000-8000-000000000001'
    references public.branches(id) on delete restrict,
  add column if not exists delivery_lat double precision,
  add column if not exists delivery_lng double precision;
alter table public.profiles
  add column if not exists branch_id uuid default 'd0000000-0000-4000-8000-000000000001'
    references public.branches(id) on delete set null,
  add column if not exists admin_branch_id uuid
    references public.branches(id) on delete set null,
  add column if not exists is_owner boolean not null default false;

create index if not exists products_branch_idx on public.products (branch_id);
create index if not exists orders_branch_created_idx on public.orders (branch_id, created_at desc);

-- اسم القسم بقى فريد جوه الفرع بس
alter table public.categories drop constraint if exists categories_name_key;
alter table public.categories drop constraint if exists categories_branch_name_key;
alter table public.categories add constraint categories_branch_name_key unique (branch_id, name);

-- ٣) المالك وأدمن الفروع: الأدمن الحاليين كلهم أدمن دنقلا
update public.profiles
   set admin_branch_id = 'd0000000-0000-4000-8000-000000000001'
 where is_admin and admin_branch_id is null;

update public.profiles p
   set is_owner = true, is_admin = true
  from auth.users u
 where u.id = p.id and lower(u.email) = 'ahmedon1991@gmail.com';

-- صلاحية الأدمن والمالك وفرع الأدمن ما بتتغير من التطبيق، إلا عن طريق دوال المالك
create or replace function public.protect_is_admin()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.is_admin := false;
      new.is_owner := false;
      new.admin_branch_id := null;
    elsif new.is_admin is distinct from old.is_admin
       or new.is_owner is distinct from old.is_owner
       or new.admin_branch_id is distinct from old.admin_branch_id then
      raise exception 'غير مسموح بتعديل صلاحية الأدمن';
    end if;
  end if;
  return new;
end;
$$;

-- ٤) دوال الصلاحيات
create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and is_owner and is_admin);
$$;

create or replace function public.is_branch_admin(p_branch uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
     where id = auth.uid() and is_admin
       and (is_owner or admin_branch_id = p_branch)
  );
$$;

create or replace function public.my_admin_branch()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select admin_branch_id from public.profiles where id = auth.uid() and is_admin;
$$;

revoke all on function public.is_owner() from public;
revoke all on function public.is_branch_admin(uuid) from public;
revoke all on function public.my_admin_branch() from public;
grant execute on function public.is_owner() to anon, authenticated;
grant execute on function public.is_branch_admin(uuid) to anon, authenticated;
grant execute on function public.my_admin_branch() to anon, authenticated;

-- ٥) صلاحيات جدول الفروع: الكل يقرأ الفروع الشغالة، المالك يتحكم في كل شي، وأدمن الفرع يعدّل فرعو
alter table public.branches enable row level security;
grant select on public.branches to anon, authenticated;
grant insert, update, delete on public.branches to authenticated;

drop policy if exists "Read active branches" on public.branches;
create policy "Read active branches" on public.branches for select to public
  using (active or public.is_branch_admin(id));
drop policy if exists "Owner manages branches" on public.branches;
create policy "Owner manages branches" on public.branches for all to authenticated
  using (public.is_owner()) with check (public.is_owner());
drop policy if exists "Branch admin updates own branch" on public.branches;
create policy "Branch admin updates own branch" on public.branches for update to authenticated
  using (public.is_branch_admin(id)) with check (public.is_branch_admin(id));

-- أدمن الفرع ما بيغيّر رمز الفرع ولا اسمو ولا إيقافو ولا ترتيبو، ده للمالك بس
create or replace function public.protect_branch_fields()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated') and not public.is_owner() then
    if new.code is distinct from old.code
       or new.name is distinct from old.name
       or new.active is distinct from old.active
       or new.sort_order is distinct from old.sort_order then
      raise exception 'تعديل اسم الفرع أو رمزه أو إيقافه من صلاحية المالك فقط';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists protect_branch_fields on public.branches;
create trigger protect_branch_fields
  before update on public.branches
  for each row execute function public.protect_branch_fields();

-- ٦) إعدادات دنقلا الحالية (app_settings) بتتنسخ لجدول الفروع كل ما الأدمن يحفظها من اللوحة الحالية
create or replace function public.mirror_settings_to_dongola()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slider jsonb;
begin
  if new.id = 1 then
    update public.branches
       set accepting_orders = coalesce(new.accepting_orders, false),
           whatsapp_phone = coalesce(new.whatsapp_phone, ''),
           bank_name = coalesce(new.bank_name, ''),
           bank_account = coalesce(new.bank_account, ''),
           bank_holder_name = coalesce(new.bank_holder_name, ''),
           delivery_fee = greatest(coalesce(new.delivery_fee, 0), 0),
           campaign_active = coalesce(new.campaign_active, false),
           campaign_title = coalesce(new.campaign_title, ''),
           campaign_marquee_text = coalesce(new.campaign_marquee_text, ''),
           campaign_discount_percentage = least(greatest(coalesce(new.campaign_discount_percentage, 0), 0), 100),
           campaign_free_delivery = coalesce(new.campaign_free_delivery, false),
           campaign_start_date = new.campaign_start_date,
           campaign_end_date = new.campaign_end_date
     where id = 'd0000000-0000-4000-8000-000000000001';
  elsif new.id = 2 then
    begin
      v_slider := case when coalesce(new.bank_account, '') ~ '^\s*\[' then new.bank_account::jsonb else '[]'::jsonb end;
    exception when others then
      v_slider := null;
    end;
    update public.branches
       set contact_phone = coalesce(new.whatsapp_phone, ''),
           contact_email = coalesce(new.bank_name, ''),
           slider_images = coalesce(v_slider, slider_images)
     where id = 'd0000000-0000-4000-8000-000000000001';
  end if;
  return new;
end;
$$;
revoke all on function public.mirror_settings_to_dongola() from public, anon, authenticated;

drop trigger if exists mirror_settings_to_dongola on public.app_settings;
create trigger mirror_settings_to_dongola
  after insert or update on public.app_settings
  for each row execute function public.mirror_settings_to_dongola();

-- ٧) الأقسام: تغيير اسم القسم ومنع حذفه جوه نفس الفرع بس
create or replace function public.sync_category_name()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.name is distinct from old.name then
    update public.products
       set category = new.name
     where category = old.name and branch_id = new.branch_id;
  end if;
  return new;
end;
$$;

create or replace function public.prevent_delete_used_category()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  select count(*) into v_count
    from public.products
   where category = old.name and branch_id = old.branch_id;
  if v_count > 0 then
    raise exception 'لا يمكن حذف القسم "%" لأن فيه % منتج. انقل المنتجات لقسم آخر أولاً.', old.name, v_count;
  end if;
  return old;
end;
$$;

-- ٨) نسخ المنيو (الأقسام والمنتجات والصور) من فرع لفرع جديد
create or replace function public._copy_branch_menu(p_from uuid, p_to uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if p_from = p_to then
    raise exception 'لا يمكن نسخ المنيو لنفس الفرع';
  end if;

  insert into public.categories (name, created_at, branch_id)
  select c.name, c.created_at, p_to
    from public.categories c
   where c.branch_id = p_from
  on conflict (branch_id, name) do nothing;

  insert into public.products (name, price, description, category, image, available, created_at, size, sizes, discount_price, branch_id)
  select p.name, p.price, p.description, p.category, p.image, p.available, p.created_at, p.size, p.sizes, p.discount_price, p_to
    from public.products p
   where p.branch_id = p_from;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public._copy_branch_menu(uuid, uuid) from public, anon, authenticated;

-- ٩) حذف الصلاحيات القديمة المكررة (في بدايل ليها بنفس المعنى)
drop policy if exists "المدير فقط يعدل حالات الطلبات" on public.orders;
drop policy if exists "المستخدم يرى طلباته والمدير يرى كل" on public.orders;
drop policy if exists "الجميع يمكنهم تصفح المنتجات" on public.products;
drop policy if exists "المدير فقط يتحكم بالمنتجات" on public.products;
drop policy if exists "المستخدم يضيف ملفه الشخصي" on public.profiles;
drop policy if exists "المستخدم يعدل ملفه الشخصي" on public.profiles;
drop policy if exists "Allow public read access to categories" on public.categories;
-- الإيصالات بقت في المخزن الخاص، والرفع في المخزن العام للنسخ القديمة جداً بس (وطلباتها ممنوعة)
drop policy if exists "Customers upload receipts only" on storage.objects;

commit;

select
  (select count(*) from public.branches) = 1 as only_dongola,
  (select count(*) from public.products where branch_id <> 'd0000000-0000-4000-8000-000000000001') = 0 as products_dongola,
  (select count(*) from public.orders where branch_id <> 'd0000000-0000-4000-8000-000000000001') = 0 as orders_dongola,
  (select count(*) from public.profiles where is_admin and admin_branch_id is null) = 0 as admins_assigned,
  (select count(*) from public.profiles where is_owner) = 1 as owner_set,
  (select accepting_orders from public.branches where code = 'DG')
    is not distinct from (select accepting_orders from public.app_settings where id = 1) as settings_copied,
  not exists (select 1 from pg_policies where policyname like 'المدير%' or policyname like 'المستخدم%' or policyname like 'الجميع%') as old_policies_gone;
