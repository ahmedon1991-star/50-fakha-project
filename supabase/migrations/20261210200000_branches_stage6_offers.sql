-- ═══════════ الفروع — المرحلة ٦: العروض — 50 فاكهة ═══════════
-- كل فرع عندو عروضو:
--   product : خصم نسبة على منتجات محددة (أي حجم).
--   combo   : منتجين أو أكتر مع بعض (بحجم محدد أو أي حجم) بنسبة خصم.
--   bogo    : اشتري كمية من منتج واحصل على منتج هدية (بتنضاف للطلب 🎁).
-- حملة الفاتورة (خصم على الطلب كلو وتوصيل مجاني) بتفضل في جدول الفروع
-- (campaign_*) عشان النسخ القديمة من التطبيق، وبتظهر مع العروض في لوحة التحكم.
--
-- القواعد (كلها بتتحسب في السيرفر):
--   • القطعة الواحدة بتاخد عرض واحد بس، والأوفر للعميل بيتختار أول.
--   • بين حملة الفاتورة وعروض المنتجات العميل بياخد الأوفر.
--   • عرض التوصيل (أول طلب مجاني، التاني بالنص) بيتجمع مع أي عرض.
--   • العرض بيشتغل بس لو مفعّل وجوه وقتو وما وصل الحد الأقصى للطلبات،
--     والهدية لازم تكون متوفرة.
begin;

create table if not exists public.offers (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete cascade,
  kind text not null check (kind in ('product', 'combo', 'bogo')),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  image text not null default '',
  active boolean not null default false,
  start_at timestamptz,
  end_at timestamptz,
  percent numeric not null default 0 check (percent >= 0 and percent <= 100),
  product_ids uuid[] not null default '{}',
  items jsonb not null default '[]'::jsonb,
  buy_product_id uuid,
  buy_size text,
  buy_qty integer not null default 1 check (buy_qty between 1 and 20),
  get_product_id uuid,
  get_size text,
  get_qty integer not null default 1 check (get_qty between 1 and 20),
  max_orders integer check (max_orders is null or max_orders > 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint offers_dates check (start_at is null or end_at is null or end_at > start_at),
  constraint offers_kind_fields check (
    (kind = 'product' and cardinality(product_ids) between 1 and 100 and percent > 0)
    or (kind = 'combo' and jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 2 and 6 and percent > 0)
    or (kind = 'bogo' and buy_product_id is not null and get_product_id is not null)
  )
);

create index if not exists offers_branch_idx on public.offers (branch_id);

alter table public.orders
  add column if not exists offers_applied jsonb not null default '[]'::jsonb;
create index if not exists orders_offers_applied_idx on public.orders using gin (offers_applied jsonb_path_ops);

-- ─── الحماية: أدمن الفرع بيدير عروض فرعو، والعميل بيقرا العروض الشغالة من branch_offers ───
alter table public.offers enable row level security;
drop policy if exists "Branch admin manages offers" on public.offers;
create policy "Branch admin manages offers" on public.offers for all to authenticated
  using (public.is_branch_admin(branch_id))
  with check (public.is_branch_admin(branch_id));
revoke all on public.offers from anon;
grant select, insert, update, delete on public.offers to authenticated;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists offers_touch on public.offers;
create trigger offers_touch before update on public.offers
  for each row execute function public.touch_updated_at();

-- سجل التعديلات بيكتب عنوان العرض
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
  if current_setting('fakha.skip_audit', true) = '1' or pg_trigger_depth() > 1 then
    return null;
  end if;

  if tg_op = 'UPDATE' then
    for v_key in select jsonb_object_keys(v_new) loop
      if v_key not in ('updated_at', 'fcm_token', 'created_at', 'auto_applied_at', 'delivered_at', 'receipt_deleted_at')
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
    if tg_op <> 'UPDATE' or not (v_changes ? 'status') then
      return null;
    end if;
    v_changes := jsonb_build_object('status', v_changes -> 'status');
  elsif tg_table_name = 'profiles' then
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
    else coalesce(v_row ->> 'name', v_row ->> 'title')
  end;

  insert into public.audit_log (user_id, user_name, branch_id, entity, action, label, changes)
  values (
    auth.uid(),
    coalesce((select p.name from public.profiles p where p.id = auth.uid()),
             nullif(current_setting('fakha.audit_actor', true), '')),
    v_branch,
    tg_table_name,
    lower(tg_op),
    v_label,
    v_changes
  );
  return null;
end;
$$;


drop trigger if exists write_audit_log on public.offers;
create trigger write_audit_log after insert or update or delete on public.offers
  for each row execute function public.write_audit_log();

-- ─── العرض شغال؟ ───
create or replace function public._offer_live(o public.offers)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select o.active
     and (o.start_at is null or now() >= o.start_at)
     and (o.end_at is null or now() <= o.end_at)
     and (o.max_orders is null or (
           select count(*) from public.orders x
            where x.offers_applied @> jsonb_build_array(jsonb_build_object('id', o.id::text))
              and x.status is distinct from 'ملغي') < o.max_orders);
$$;
revoke all on function public._offer_live(public.offers) from public, anon, authenticated;

-- العروض الشغالة لفرع (للعميل)
create or replace function public.branch_offers(p_branch uuid)
returns setof public.offers
language sql
stable
security definer
set search_path = public
as $$
  select o.*
    from public.offers o
    join public.branches b on b.id = o.branch_id and b.active
   where o.branch_id = p_branch
     and (p_branch = 'd0000000-0000-4000-8000-000000000001' or public.client_knows_branches())
     and public._offer_live(o)
   order by o.sort_order, o.created_at;
$$;
revoke all on function public.branch_offers(uuid) from public;
grant execute on function public.branch_offers(uuid) to anon, authenticated;

-- ─── حساب الطلب ───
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
  v_base_fee numeric;
  -- سطور الطلب للعروض
  l_pid uuid[] := '{}';
  l_size text[] := '{}';
  l_unit numeric[] := '{}';
  l_rem int[] := '{}';
  n_lines int;
  -- العروض
  v_offers public.offers[];
  o public.offers;
  v_gift jsonb := '{}'::jsonb;
  v_applied jsonb := '{}'::jsonb;
  v_prod_money numeric := 0;
  v_prod_value numeric := 0;
  v_iter int := 0;
  i int;
  k int;
  ci jsonb;
  tmp_rem int[];
  chosen int[];
  best_i int;
  v_total numeric;
  v_need int;
  v_ok boolean;
  v_s numeric;
  v_score numeric;
  b_score numeric;
  b_saving numeric;
  b_lines int[];
  b_offer public.offers;
  v_campaign_value numeric := 0;
  v_use_campaign boolean := false;
  v_offers_out jsonb := '[]'::jsonb;
  v_key text;
begin
  select * into v_branch from public.branches where id = p_branch;
  if not found or not v_branch.active then
    raise exception 'هذا الفرع غير متاح حالياً، يرجى اختيار فرع آخر';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'الطلب لا يحتوي على أصناف';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    -- الهدايا بيضيفها السيرفر براهو
    if coalesce(v_item->>'gift', '') = 'true' then
      continue;
    end if;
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
    l_pid := l_pid || v_pid::uuid;
    l_size := l_size || v_size_name;
    l_unit := l_unit || v_unit;
    l_rem := l_rem || v_qty;
    v_unit := null;
  end loop;

  if jsonb_array_length(v_out) = 0 then
    raise exception 'الطلب لا يحتوي على أصناف';
  end if;
  n_lines := array_length(l_pid, 1);

  -- ─── التوصيل ───
  if p_user_id is null then
    v_base_fee := v_branch.delivery_fee;
  elsif v_branch.delivery_offer_enabled then
    -- عرض التوصيل مرة واحدة للعميل في كل الفروع
    v_prev_orders := public._previous_orders_count(p_user_id);
    v_base_fee := case
      when v_prev_orders = 0 then 0
      when v_prev_orders = 1 then v_branch.delivery_fee * 0.5
      else v_branch.delivery_fee
    end;
  else
    v_base_fee := v_branch.delivery_fee;
  end if;
  v_fee := v_base_fee;

  -- ─── عروض المنتجات ───
  v_offers := array(
    select x from public.offers x
     where x.branch_id = p_branch and public._offer_live(x)
     order by x.sort_order, x.created_at);

  -- هدية كل عرض "اشتري واحصل": لازم تكون متوفرة في الفرع
  foreach o in array coalesce(v_offers, '{}'::public.offers[]) loop
    if o.kind = 'bogo' then
      select jsonb_build_object(
               'product_id', p.id::text,
               'name', p.name,
               'size', coalesce(nullif(o.get_size, ''),
                         case when jsonb_typeof(to_jsonb(p.sizes)) = 'array' and jsonb_array_length(to_jsonb(p.sizes)) > 0
                              then to_jsonb(p.sizes)->0->>'name' end),
               'unit', coalesce(
                         (select (s->>'price')::numeric from jsonb_array_elements(
                            case when jsonb_typeof(to_jsonb(p.sizes)) = 'array' then to_jsonb(p.sizes) else '[]'::jsonb end) s
                           where s->>'name' = coalesce(nullif(o.get_size, ''), to_jsonb(p.sizes)->0->>'name') limit 1),
                         nullif(p.discount_price, 0)::numeric, p.price::numeric, 0))
        into v_item
        from public.products p
       where p.id = o.get_product_id and p.branch_id = p_branch and coalesce(p.available, true);
      if found and (v_item->>'unit')::numeric > 0 then
        v_gift := v_gift || jsonb_build_object(o.id::text, v_item);
      end if;
    end if;
  end loop;

  loop
    v_iter := v_iter + 1;
    exit when v_iter > 300 or coalesce(array_length(v_offers, 1), 0) = 0;
    b_score := 0;
    b_saving := 0;
    b_lines := null;

    foreach o in array v_offers loop
      if o.kind = 'product' then
        for i in 1..n_lines loop
          if l_rem[i] > 0 and l_pid[i] = any (o.product_ids) then
            v_s := round(l_unit[i] * o.percent / 100.0);
            if v_s > b_score then
              b_score := v_s;
              b_saving := v_s * l_rem[i];
              b_lines := array_fill(i, array[l_rem[i]]);
              b_offer := o;
            end if;
          end if;
        end loop;

      elsif o.kind = 'combo' then
        tmp_rem := l_rem;
        chosen := '{}';
        v_total := 0;
        v_ok := true;
        for ci in select value from jsonb_array_elements(o.items) loop
          best_i := null;
          for i in 1..n_lines loop
            if tmp_rem[i] > 0 and l_pid[i]::text = ci->>'product_id'
               and (nullif(ci->>'size', '') is null or l_size[i] = ci->>'size')
               and (best_i is null or l_unit[i] > l_unit[best_i]) then
              best_i := i;
            end if;
          end loop;
          if best_i is null then
            v_ok := false;
            exit;
          end if;
          tmp_rem[best_i] := tmp_rem[best_i] - 1;
          chosen := chosen || best_i;
          v_total := v_total + l_unit[best_i];
        end loop;
        if v_ok and cardinality(chosen) > 0 then
          v_s := round(v_total * o.percent / 100.0);
          v_score := v_s / cardinality(chosen);
          if v_s > 0 and v_score > b_score then
            b_score := v_score;
            b_saving := v_s;
            b_lines := chosen;
            b_offer := o;
          end if;
        end if;

      elsif o.kind = 'bogo' and v_gift ? o.id::text then
        -- القطع المشتراة: الأرخص أول، عشان الغالية تفضل لعروض النسبة
        tmp_rem := l_rem;
        chosen := '{}';
        v_need := o.buy_qty;
        while v_need > 0 loop
          best_i := null;
          for i in 1..n_lines loop
            if tmp_rem[i] > 0 and l_pid[i] = o.buy_product_id
               and (nullif(o.buy_size, '') is null or l_size[i] = o.buy_size)
               and (best_i is null or l_unit[i] < l_unit[best_i]) then
              best_i := i;
            end if;
          end loop;
          exit when best_i is null;
          tmp_rem[best_i] := tmp_rem[best_i] - 1;
          chosen := chosen || best_i;
          v_need := v_need - 1;
        end loop;
        if v_need = 0 then
          v_s := (v_gift -> o.id::text ->> 'unit')::numeric * o.get_qty;
          v_score := v_s / o.buy_qty;
          if v_s > 0 and v_score > b_score then
            b_score := v_score;
            b_saving := v_s;
            b_lines := chosen;
            b_offer := o;
          end if;
        end if;
      end if;
    end loop;

    exit when b_score <= 0 or b_lines is null;

    foreach k in array b_lines loop
      l_rem[k] := l_rem[k] - 1;
    end loop;
    v_key := b_offer.id::text;
    v_applied := jsonb_set(v_applied, array[v_key], jsonb_build_object(
      'id', v_key,
      'kind', b_offer.kind,
      'title', b_offer.title,
      'times', coalesce((v_applied -> v_key ->> 'times')::int, 0)
               + case when b_offer.kind = 'product' then cardinality(b_lines) else 1 end,
      'saving', coalesce((v_applied -> v_key ->> 'saving')::numeric, 0) + b_saving
    ));
    v_prod_value := v_prod_value + b_saving;
    if b_offer.kind <> 'bogo' then
      v_prod_money := v_prod_money + b_saving;
    end if;
  end loop;

  -- ─── حملة الفاتورة ───
  v_campaign_active := v_branch.campaign_active
    and v_branch.campaign_start_date is not null and v_branch.campaign_end_date is not null
    and now() between v_branch.campaign_start_date and v_branch.campaign_end_date;
  if v_campaign_active then
    v_campaign_value := round(v_subtotal * coalesce(v_branch.campaign_discount_percentage, 0) / 100.0)
      + case when v_branch.campaign_free_delivery then v_base_fee else 0 end;
    v_use_campaign := v_campaign_value > 0 and v_campaign_value >= v_prod_value;
  end if;

  if v_use_campaign then
    v_discount := round(v_subtotal * coalesce(v_branch.campaign_discount_percentage, 0) / 100.0);
    if v_branch.campaign_free_delivery then
      v_fee := 0;
    end if;
    v_offers_out := jsonb_build_array(jsonb_build_object(
      'id', 'campaign',
      'kind', 'invoice',
      'title', coalesce(nullif(v_branch.campaign_title, ''), 'حملة الفاتورة'),
      'times', 1,
      'saving', v_campaign_value));
  elsif v_prod_value > 0 then
    v_discount := v_prod_money;
    select coalesce(jsonb_agg(value order by value->>'title'), '[]'::jsonb) into v_offers_out
      from jsonb_each(v_applied);
    -- الهدايا
    for v_item in select value from jsonb_each(v_applied) loop
      if v_item->>'kind' = 'bogo' then
        select * into o from unnest(v_offers) x where x.id::text = v_item->>'id';
        v_out := v_out || jsonb_build_array(jsonb_build_object(
          'product_id', v_gift -> (v_item->>'id') ->> 'product_id',
          'name', v_gift -> (v_item->>'id') ->> 'name',
          'price', 0,
          'quantity', (v_item->>'times')::int * o.get_qty,
          'selectedSize', v_gift -> (v_item->>'id') ->> 'size',
          'gift', true,
          'offer_id', v_item->>'id'));
      end if;
    end loop;
  end if;

  return jsonb_build_object(
    'items', v_out,
    'subtotal', v_subtotal,
    'discount', v_discount,
    'delivery_fee', v_fee,
    'base_delivery_fee', v_branch.delivery_fee,
    'offers', v_offers_out,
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
  new.offers_applied := coalesce(v_calc->'offers', '[]'::jsonb);
  return new;
end;
$$;

-- السلة بتعرض نفس الحساب البيعملو السيرفر
create or replace function public.quote_order(p_items jsonb, p_branch uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select public._calculate_order(auth.uid(), p_items, p_branch);
$$;
revoke all on function public.quote_order(jsonb, uuid) from public;
grant execute on function public.quote_order(jsonb, uuid) to anon, authenticated;

-- ─── تقرير العروض للأدمن ───
create or replace function public.offer_report(p_branch uuid)
returns table (offer_id text, orders integer, sales numeric, saving numeric)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_branch_admin(p_branch) then
    raise exception 'ما عندك صلاحية على الفرع ده';
  end if;
  return query
    select e->>'id', count(distinct o.id)::int, sum(o.total_amount)::numeric, sum((e->>'saving')::numeric)
      from public.orders o
      cross join lateral jsonb_array_elements(o.offers_applied) e
     where o.branch_id = p_branch
       and o.status is distinct from 'ملغي'
     group by e->>'id';
end;
$$;
revoke all on function public.offer_report(uuid) from public, anon;
grant execute on function public.offer_report(uuid) to authenticated;

commit;

select
  to_regclass('public.offers') is not null as offers_ok,
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'orders' and column_name = 'offers_applied') = 1 as orders_col_ok,
  has_function_privilege('anon', 'public.quote_order(jsonb, uuid)', 'execute') as quote_ok,
  not has_function_privilege('anon', 'public._calculate_order(uuid, jsonb, uuid)', 'execute') as calc_private,
  not has_table_privilege('anon', 'public.offers', 'select') as offers_private;
