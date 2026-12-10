-- مشروع الفروع — المرحلة ٢: السيرفر
--  * الحماية بين الفروع: أدمن الفرع بيشوف ويعدّل فرعو بس (الطلبات، المنيو، الأقسام، الإيصالات، العملاء).
--  * المالك بيشوف ويعدّل كل الفروع.
--  * حساب السعر من منيو فرع الطلب، والحملة ورسوم التوصيل وعرض التوصيل من إعدادات الفرع.
--  * رقم الفاتورة برمز الفرع (DG-12345678). الطلبات القديمة أرقامها زي ما هي.
--  * النسخ الما بتعرف الفروع (الحالية) بتشوف منيو دنقلا بس. النسخة الجديدة بترسل الترويسة x-fakha-branches: 1.
begin;

-- ١) هل التطبيق بيعرف الفروع؟ (النسخة الجديدة بترسل ترويسة خاصة)
create or replace function public.client_knows_branches()
returns boolean
language sql
stable
set search_path = public
as $$
  select coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-fakha-branches', '') = '1';
$$;
revoke all on function public.client_knows_branches() from public;
grant execute on function public.client_knows_branches() to anon, authenticated;

-- ٢) المنتجات والأقسام: العميل بيشوف منيو الفروع الشغالة، والأدمن بيدير فرعو بس
drop policy if exists "Allow public read products" on public.products;
drop policy if exists "Allow admin manage products" on public.products;
create policy "Read products of active branches" on public.products for select to public
  using (
    (branch_id in (select b.id from public.branches b where b.active)
     and (branch_id = 'd0000000-0000-4000-8000-000000000001' or public.client_knows_branches()))
    or public.is_branch_admin(branch_id)
  );
create policy "Branch admin manages products" on public.products for all to authenticated
  using (public.is_branch_admin(branch_id))
  with check (public.is_branch_admin(branch_id));

drop policy if exists "Allow public read categories" on public.categories;
drop policy if exists "Allow admin manage categories" on public.categories;
create policy "Read categories of active branches" on public.categories for select to public
  using (
    (branch_id in (select b.id from public.branches b where b.active)
     and (branch_id = 'd0000000-0000-4000-8000-000000000001' or public.client_knows_branches()))
    or public.is_branch_admin(branch_id)
  );
create policy "Branch admin manages categories" on public.categories for all to authenticated
  using (public.is_branch_admin(branch_id))
  with check (public.is_branch_admin(branch_id));

-- ٣) الطلبات: العميل بيشوف طلباتو، والأدمن طلبات فرعو بس، والطلب الجديد لفرع شغال وفاتح الطلبات
drop policy if exists "Allow users to read own orders" on public.orders;
drop policy if exists "Allow admin update orders" on public.orders;
drop policy if exists "Allow admin delete orders" on public.orders;
drop policy if exists "Customers insert own pending orders" on public.orders;
create policy "Read own or branch orders" on public.orders for select to public
  using (auth.uid() = user_id or public.is_branch_admin(branch_id));
create policy "Branch admin updates orders" on public.orders for update to public
  using (public.is_branch_admin(branch_id))
  with check (public.is_branch_admin(branch_id));
create policy "Branch admin deletes orders" on public.orders for delete to public
  using (public.is_branch_admin(branch_id));
create policy "Customers insert own pending orders" on public.orders for insert to authenticated
  with check (
    auth.uid() = user_id
    and status = 'قيد الانتظار'
    and coalesce(admin_cleared, false) = false
    and coalesce(archived, false) = false
    and exists (select 1 from public.branches b where b.id = branch_id and b.active and b.accepting_orders)
  );

-- ٤) العملاء: الأدمن بيشوف عملاء فرعو والعملاء العندهم طلبات في فرعو بس، والتعديل لصاحب الحساب أو المالك
drop policy if exists "Allow users to read own profile" on public.profiles;
drop policy if exists "Allow users to update own profile" on public.profiles;
create policy "Read own or branch profiles" on public.profiles for select to public
  using (
    auth.uid() = id
    or public.is_owner()
    or (branch_id is not null and public.is_branch_admin(branch_id))
    or exists (select 1 from public.orders o where o.user_id = profiles.id and public.is_branch_admin(o.branch_id))
  );
create policy "Update own profile" on public.profiles for update to public
  using (auth.uid() = id or public.is_owner());

-- ٥) إعدادات app_settings بتاعة دنقلا والسحب: لأدمن دنقلا والمالك بس
drop policy if exists "Allow admin manage settings" on public.app_settings;
create policy "Dongola admin manages settings" on public.app_settings for all to authenticated
  using (public.is_branch_admin('d0000000-0000-4000-8000-000000000001'))
  with check (public.is_branch_admin('d0000000-0000-4000-8000-000000000001'));

-- ٦) الإيصالات: الأدمن بيفتح إيصالات طلبات فرعو بس
drop policy if exists "Admins manage receipts" on storage.objects;
create policy "Branch admins manage receipts" on storage.objects for all to authenticated
  using (
    bucket_id = 'receipts'
    and exists (select 1 from public.orders o
                 where o.transfer_receipt = objects.name and public.is_branch_admin(o.branch_id))
  )
  with check (
    bucket_id = 'receipts'
    and exists (select 1 from public.orders o
                 where o.transfer_receipt = objects.name and public.is_branch_admin(o.branch_id))
  );

-- ٧) حساب الطلب حسب الفرع
drop function if exists public._calculate_order(uuid, jsonb);
create or replace function public._calculate_order(p_user_id uuid, p_items jsonb, p_branch uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_branch public.branches%rowtype;
  v_item jsonb;
  v_out jsonb := '[]'::jsonb;
  v_found boolean;
  v_pid text;
  v_pname text;
  v_price numeric;
  v_discount_price numeric;
  v_sizes jsonb;
  v_available boolean;
  v_size_name text;
  v_unit numeric;
  v_qty int;
  v_subtotal numeric := 0;
  v_campaign_active boolean;
  v_prev_orders int;
  v_discount numeric := 0;
  v_fee numeric;
begin
  select * into v_branch from public.branches where id = p_branch;
  if not found or not v_branch.active then
    raise exception 'هذا الفرع غير متاح حالياً، يرجى اختيار فرع آخر';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'الطلب لا يحتوي على أصناف';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if coalesce(v_item->>'quantity', '') !~ '^[0-9]{1,4}$' or (v_item->>'quantity')::int < 1 then
      raise exception 'كمية غير صحيحة للصنف %', coalesce(v_item->>'name', '');
    end if;
    v_qty := (v_item->>'quantity')::int;

    v_found := false;
    if coalesce(v_item->>'product_id', '') <> '' then
      select p.id::text, p.name, p.price::numeric, p.discount_price::numeric, to_jsonb(p.sizes), coalesce(p.available, true)
        into v_pid, v_pname, v_price, v_discount_price, v_sizes, v_available
        from public.products p
       where p.id::text = v_item->>'product_id' and p.branch_id = p_branch;
      v_found := found;
    end if;
    if not v_found then
      select p.id::text, p.name, p.price::numeric, p.discount_price::numeric, to_jsonb(p.sizes), coalesce(p.available, true)
        into v_pid, v_pname, v_price, v_discount_price, v_sizes, v_available
        from public.products p
       where p.name = v_item->>'name' and p.branch_id = p_branch
       order by coalesce(p.available, true) desc, p.created_at desc
       limit 1;
      v_found := found;
    end if;
    if not v_found or not v_available then
      raise exception 'الصنف "%" غير متوفر حالياً، يرجى حذفه من السلة', coalesce(v_pname, v_item->>'name', '');
    end if;

    v_size_name := nullif(v_item->>'selectedSize', '');
    if v_size_name is not null then
      select (s->>'price')::numeric into v_unit
        from jsonb_array_elements(case when jsonb_typeof(v_sizes) = 'array' then v_sizes else '[]'::jsonb end) s
       where s->>'name' = v_size_name
       limit 1;
      if v_unit is null then
        raise exception 'الحجم "%" غير متوفر للصنف "%"', v_size_name, v_pname;
      end if;
    elsif coalesce(v_discount_price, 0) > 0 then
      v_unit := v_discount_price;
    else
      v_unit := coalesce(v_price, 0);
    end if;

    v_subtotal := v_subtotal + v_unit * v_qty;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'product_id', v_pid,
      'name', v_pname,
      'price', v_unit,
      'quantity', v_qty,
      'selectedSize', v_size_name
    ));
    v_unit := null;
  end loop;

  v_campaign_active := v_branch.campaign_active
    and v_branch.campaign_start_date is not null and v_branch.campaign_end_date is not null
    and now() between v_branch.campaign_start_date and v_branch.campaign_end_date;

  if v_campaign_active then
    v_discount := round(v_subtotal * v_branch.campaign_discount_percentage / 100.0);
  end if;

  if v_campaign_active and v_branch.campaign_free_delivery then
    v_fee := 0;
  elsif v_branch.delivery_offer_enabled then
    -- عرض التوصيل مرة واحدة للعميل في كل الفروع (الطلبات السابقة من كل الفروع بتتحسب)
    v_prev_orders := public._previous_orders_count(p_user_id);
    v_fee := case
      when v_prev_orders = 0 then 0
      when v_prev_orders = 1 then v_branch.delivery_fee * 0.5
      else v_branch.delivery_fee
    end;
  else
    v_fee := v_branch.delivery_fee;
  end if;

  return jsonb_build_object(
    'items', v_out,
    'subtotal', v_subtotal,
    'discount', v_discount,
    'delivery_fee', v_fee,
    'total', v_subtotal - v_discount + v_fee
  );
end;
$$;
revoke all on function public._calculate_order(uuid, jsonb, uuid) from public, anon, authenticated;

create or replace function public.price_new_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_calc jsonb;
begin
  v_calc := public._calculate_order(new.user_id, to_jsonb(new.items), new.branch_id);
  new.items := v_calc->'items';
  new.subtotal := (v_calc->>'subtotal')::numeric;
  new.discount_amount := (v_calc->>'discount')::numeric;
  new.delivery_fee := (v_calc->>'delivery_fee')::numeric;
  new.total_amount := (v_calc->>'total')::numeric;
  return new;
end;
$$;

-- ٨) رقم الفاتورة: رمز الفرع + 8 أرقام، والسيرفر هو البيحددو دايماً
create or replace function public.ensure_unique_order_number()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
begin
  select code into v_code from public.branches where id = new.branch_id;
  v_code := coalesce(v_code, 'DG');
  loop
    new.order_number := v_code || '-' || (10000000 + floor(random() * 90000000))::bigint::text;
    exit when not exists (select 1 from public.orders where order_number = new.order_number);
  end loop;
  return new;
end;
$$;

-- ٩) العميل الجديد بيتسجل في الفرع الاختارو (النسخة الجديدة بترسلو)، وإلا دنقلا
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_branch uuid;
begin
  if coalesce(new.raw_user_meta_data->>'branch_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select id into v_branch from public.branches
     where id = (new.raw_user_meta_data->>'branch_id')::uuid and active;
  end if;
  insert into public.profiles (id, name, phone, is_admin, branch_id)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'name', 'عميلنا'),
    coalesce(new.raw_user_meta_data->>'phone', ''),
    false,
    coalesce(v_branch, 'd0000000-0000-4000-8000-000000000001')
  );
  return new;
end;
$$;

commit;

select
  exists (select 1 from pg_proc where proname = '_calculate_order' and pronargs = 3)
    and not exists (select 1 from pg_proc where proname = '_calculate_order' and pronargs = 2) as branch_pricing,
  not exists (select 1 from pg_policies
               where schemaname in ('public', 'storage')
                 and (coalesce(qual, '') || coalesce(with_check, '')) ~ 'is_admin\(\)'
                 and policyname <> 'Admin Manage Access') as branch_rules,
  exists (select 1 from pg_policies where policyname = 'Branch admins manage receipts') as receipts_rules,
  (select count(*) from public.products) > 0 as menu_ok;
