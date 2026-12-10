-- مشروع الفروع — المرحلة ٣: دوال لوحة التحكم وصفحة المالك
--  * إنشاء فرع مع نسخ المنيو، وحذف الفرع الما عندو طلبات.
--  * إضافة أدمن لفرع بالإيميل، ونقلو، وسحب الصلاحية، وقائمة الأدمن.
--  * إعدادات دنقلا الجديدة (جدول الفروع) بتتنسخ لـ app_settings عشان النسخ الحالية من التطبيق.
--  * تغيير أسعار الفرع دفعة واحدة بنسبة.
--  * سجل التعديلات: مين غيّر شنو ومتين.
begin;

-- ١) سجل التعديلات
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  user_name text,
  branch_id uuid,
  entity text not null,
  action text not null,
  label text,
  changes jsonb not null default '{}'::jsonb
);
alter table public.audit_log drop constraint if exists audit_log_branch_id_fkey;
create index if not exists audit_log_branch_at_idx on public.audit_log (branch_id, at desc);
create index if not exists audit_log_at_idx on public.audit_log (at desc);

alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;
drop policy if exists "Branch admin reads audit log" on public.audit_log;
create policy "Branch admin reads audit log" on public.audit_log for select to authenticated
  using (public.is_owner() or (branch_id is not null and public.is_branch_admin(branch_id)));

create or replace function public.write_audit_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_changes jsonb := '{}'::jsonb;
  v_key text;
  v_branch uuid;
  v_label text;
begin
  -- التغييرات التلقائية الجاية من مشغّل تاني (نسخ الإعدادات، تغيير اسم القسم) ما بتتسجل مرتين
  if current_setting('fakha.skip_audit', true) = '1' or pg_trigger_depth() > 1 then
    return null;
  end if;

  if tg_op = 'UPDATE' then
    for v_key in select jsonb_object_keys(v_new) loop
      if v_key not in ('updated_at', 'fcm_token', 'created_at')
         and (v_old -> v_key) is distinct from (v_new -> v_key) then
        v_changes := v_changes || jsonb_build_object(v_key, jsonb_build_array(v_old -> v_key, v_new -> v_key));
      end if;
    end loop;
    if v_changes = '{}'::jsonb then
      return null;
    end if;
  elsif tg_op = 'INSERT' then
    v_changes := v_new - 'created_at' - 'updated_at';
  else
    v_changes := v_old - 'created_at' - 'updated_at';
  end if;

  if tg_table_name = 'orders' then
    -- الطلبات: تغيير الحالة بس (الأرشفة اليومية التلقائية ما بتتسجل)
    if tg_op <> 'UPDATE' or not (v_changes ? 'status') then
      return null;
    end if;
    v_changes := jsonb_build_object('status', v_changes -> 'status');
  elsif tg_table_name = 'profiles' then
    -- العملاء: تغيير صلاحيات الأدمن بس
    if not (v_changes ?| array['is_admin', 'is_owner', 'admin_branch_id']) then
      return null;
    end if;
    v_changes := jsonb_strip_nulls(jsonb_build_object(
      'is_admin', v_changes -> 'is_admin',
      'is_owner', v_changes -> 'is_owner',
      'admin_branch_id', v_changes -> 'admin_branch_id'));
  end if;

  v_branch := case tg_table_name
    when 'branches' then (v_row ->> 'id')::uuid
    when 'app_settings' then 'd0000000-0000-4000-8000-000000000001'::uuid
    when 'profiles' then coalesce((v_new ->> 'admin_branch_id')::uuid, (v_old ->> 'admin_branch_id')::uuid)
    else (v_row ->> 'branch_id')::uuid
  end;
  v_label := case tg_table_name
    when 'orders' then v_row ->> 'order_number'
    when 'app_settings' then 'إعدادات ' || (v_row ->> 'id')
    else v_row ->> 'name'
  end;

  insert into public.audit_log (user_id, user_name, branch_id, entity, action, label, changes)
  values (
    auth.uid(),
    (select p.name from public.profiles p where p.id = auth.uid()),
    v_branch,
    tg_table_name,
    lower(tg_op),
    v_label,
    v_changes
  );
  return null;
end;
$$;
revoke all on function public.write_audit_log() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['products', 'categories', 'branches', 'app_settings', 'orders', 'profiles'] loop
    execute format('drop trigger if exists write_audit_log on public.%I', t);
    execute format('create trigger write_audit_log after insert or update or delete on public.%I
                    for each row execute function public.write_audit_log()', t);
  end loop;
end $$;

-- ٢) نسخ المنيو بدون ما يملا السجل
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
  perform set_config('fakha.skip_audit', '1', true);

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

  perform set_config('fakha.skip_audit', '', true);
  return v_count;
end;
$$;
revoke all on function public._copy_branch_menu(uuid, uuid) from public, anon, authenticated;

-- ٣) إنشاء فرع جديد (للمالك): الفرع بيبدأ قافل الطلبات وعرض التوصيل مقفول، ومنيو منسوخ من فرع تاني
create or replace function public.owner_create_branch(
  p_name text, p_code text, p_state text, p_city text, p_copy_from uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_name text := btrim(coalesce(p_name, ''));
begin
  if not public.is_owner() then
    raise exception 'هذه العملية للمالك فقط';
  end if;
  if v_name = '' then
    raise exception 'اكتب اسم الفرع';
  end if;
  if v_code !~ '^[A-Z]{2,4}$' then
    raise exception 'رمز الفاتورة لازم يكون من 2 إلى 4 حروف إنجليزية، مثل KH';
  end if;
  if exists (select 1 from public.branches where code = v_code) then
    raise exception 'رمز الفاتورة % مستخدم لفرع تاني', v_code;
  end if;
  if exists (select 1 from public.branches where name = v_name) then
    raise exception 'في فرع بنفس الاسم';
  end if;

  insert into public.branches (name, code, state, city, sort_order)
  values (v_name, v_code, btrim(coalesce(p_state, '')), btrim(coalesce(p_city, '')),
          coalesce((select max(sort_order) from public.branches), 0) + 1)
  returning id into v_id;

  if p_copy_from is not null then
    perform public._copy_branch_menu(p_copy_from, v_id);
  end if;
  return v_id;
end;
$$;

-- ٤) حذف فرع (للمالك): بس لو ما عندو طلبات، وإلا يتوقف
create or replace function public.owner_delete_branch(p_branch uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_owner() then
    raise exception 'هذه العملية للمالك فقط';
  end if;
  if p_branch = 'd0000000-0000-4000-8000-000000000001' then
    raise exception 'فرع دنقلا هو الفرع الأساسي وما بينحذف، ممكن توقفه بس';
  end if;
  if exists (select 1 from public.orders where branch_id = p_branch) then
    raise exception 'الفرع ده عندو طلبات، فما بينحذف عشان الفواتير ما تضيع. أوقفه بدل الحذف';
  end if;
  if exists (select 1 from public.profiles where admin_branch_id = p_branch and is_admin and not is_owner) then
    raise exception 'اسحب صلاحية أدمن الفرع أو انقله لفرع تاني أولاً';
  end if;
  perform set_config('fakha.skip_audit', '1', true);
  delete from public.products where branch_id = p_branch;
  delete from public.categories where branch_id = p_branch;
  perform set_config('fakha.skip_audit', '', true);
  update public.profiles set branch_id = 'd0000000-0000-4000-8000-000000000001' where branch_id = p_branch;
  delete from public.branches where id = p_branch;
end;
$$;

-- ٥) أدمن الفروع (للمالك)
create or replace function public.owner_list_admins()
returns table (id uuid, name text, email text, phone text, branch_id uuid, is_owner boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_owner() then
    raise exception 'هذه العملية للمالك فقط';
  end if;
  return query
    select p.id, p.name, u.email::text, p.phone, p.admin_branch_id, p.is_owner
      from public.profiles p
      join auth.users u on u.id = p.id
     where p.is_admin
     order by p.is_owner desc, p.name;
end;
$$;

create or replace function public.owner_set_branch_admin(p_email text, p_branch uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_name text;
begin
  if not public.is_owner() then
    raise exception 'هذه العملية للمالك فقط';
  end if;
  if not exists (select 1 from public.branches where id = p_branch) then
    raise exception 'الفرع غير موجود';
  end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(coalesce(p_email, '')));
  if v_user is null then
    raise exception 'ما في حساب بالإيميل ده. خلي الشخص يسجل في التطبيق أولاً بنفس الإيميل';
  end if;
  if v_user = auth.uid() then
    raise exception 'إنت المالك، وبتدخل على كل الفروع أصلاً';
  end if;
  update public.profiles
     set is_admin = true, admin_branch_id = p_branch
   where id = v_user
  returning name into v_name;
  if not found then
    raise exception 'الحساب ده ما عندو ملف في التطبيق';
  end if;
  return coalesce(v_name, '');
end;
$$;

create or replace function public.owner_revoke_admin(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_owner() then
    raise exception 'هذه العملية للمالك فقط';
  end if;
  if p_user = auth.uid() then
    raise exception 'ما بتقدر تسحب صلاحيتك إنت';
  end if;
  update public.profiles
     set is_admin = false, admin_branch_id = null, is_owner = false
   where id = p_user;
end;
$$;

revoke all on function public.owner_create_branch(text, text, text, text, uuid) from public, anon;
revoke all on function public.owner_delete_branch(uuid) from public, anon;
revoke all on function public.owner_list_admins() from public, anon;
revoke all on function public.owner_set_branch_admin(text, uuid) from public, anon;
revoke all on function public.owner_revoke_admin(uuid) from public, anon;
grant execute on function public.owner_create_branch(text, text, text, text, uuid) to authenticated;
grant execute on function public.owner_delete_branch(uuid) to authenticated;
grant execute on function public.owner_list_admins() to authenticated;
grant execute on function public.owner_set_branch_admin(text, uuid) to authenticated;
grant execute on function public.owner_revoke_admin(uuid) to authenticated;

-- ٦) تغيير أسعار الفرع دفعة واحدة (السعر، وسعر التخفيض، وأسعار الأحجام)، مع التقريب
create or replace function public.bulk_update_prices(
  p_branch uuid, p_category text, p_percent numeric, p_round_to integer
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_factor numeric;
  v_round numeric := greatest(coalesce(p_round_to, 1), 1);
  v_count integer;
begin
  if not public.is_branch_admin(p_branch) then
    raise exception 'ما عندك صلاحية على الفرع ده';
  end if;
  if p_percent is null or p_percent = 0 or p_percent < -90 or p_percent > 300 then
    raise exception 'النسبة لازم تكون بين -90%% و 300%%';
  end if;
  v_factor := 1 + p_percent / 100.0;

  update public.products p
     set price = round(p.price * v_factor / v_round) * v_round,
         discount_price = case when coalesce(p.discount_price, 0) > 0
                               then round(p.discount_price * v_factor / v_round) * v_round
                               else p.discount_price end,
         sizes = case when jsonb_typeof(p.sizes) = 'array' then (
                   select coalesce(jsonb_agg(
                            case when jsonb_typeof(s) = 'object' and (s ->> 'price') ~ '^[0-9]+(\.[0-9]+)?$'
                                 then s || jsonb_build_object('price', round((s ->> 'price')::numeric * v_factor / v_round) * v_round)
                                 else s end
                            order by ord), '[]'::jsonb)
                     from jsonb_array_elements(p.sizes) with ordinality as e(s, ord))
                 else p.sizes end
   where p.branch_id = p_branch
     and (nullif(btrim(coalesce(p_category, '')), '') is null or p.category = p_category);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.bulk_update_prices(uuid, text, numeric, integer) from public, anon;
grant execute on function public.bulk_update_prices(uuid, text, numeric, integer) to authenticated;

-- ٧) إعدادات دنقلا بالاتجاهين: اللوحة الجديدة بتحفظ في جدول الفروع، والنسخ الحالية بتقرأ app_settings
create or replace function public.mirror_settings_to_dongola()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slider jsonb;
begin
  if pg_trigger_depth() > 1 then
    return new;
  end if;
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

create or replace function public.mirror_dongola_to_settings()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if pg_trigger_depth() > 1 or new.id <> 'd0000000-0000-4000-8000-000000000001' then
    return new;
  end if;
  update public.app_settings
     set accepting_orders = new.accepting_orders,
         whatsapp_phone = new.whatsapp_phone,
         bank_name = new.bank_name,
         bank_account = new.bank_account,
         bank_holder_name = new.bank_holder_name,
         delivery_fee = new.delivery_fee,
         campaign_active = new.campaign_active,
         campaign_title = new.campaign_title,
         campaign_marquee_text = new.campaign_marquee_text,
         campaign_discount_percentage = new.campaign_discount_percentage,
         campaign_free_delivery = new.campaign_free_delivery,
         campaign_start_date = new.campaign_start_date,
         campaign_end_date = new.campaign_end_date,
         updated_at = now()
   where id = 1;
  update public.app_settings
     set whatsapp_phone = new.contact_phone,
         bank_name = new.contact_email,
         bank_account = new.slider_images::text,
         updated_at = now()
   where id = 2;
  return new;
end;
$$;
revoke all on function public.mirror_dongola_to_settings() from public, anon, authenticated;

drop trigger if exists mirror_dongola_to_settings on public.branches;
create trigger mirror_dongola_to_settings
  after update on public.branches
  for each row execute function public.mirror_dongola_to_settings();

-- ٨) لوحة التحكم بتتابع تغييرات الفروع لحظياً (فتح وقفل الطلبات)
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'branches') then
    execute 'alter publication supabase_realtime add table public.branches';
  end if;
end $$;

commit;

select
  exists (select 1 from pg_proc where proname = 'owner_create_branch') as owner_tools,
  exists (select 1 from pg_proc where proname = 'bulk_update_prices') as bulk_prices,
  (select count(*) from pg_trigger where tgname = 'write_audit_log') = 6 as audit_log,
  exists (select 1 from pg_trigger where tgname = 'mirror_dongola_to_settings') as settings_sync;
