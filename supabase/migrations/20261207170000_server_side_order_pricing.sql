-- ═══════════ حساب أسعار الطلبات في قاعدة البيانات — 50 فاكهة ═══════════
-- كل طلب جديد يُعاد حسابه هنا من أسعار المنتجات الحقيقية، وأي سعر أو إجمالي
-- يرسله التطبيق يُستبدل. يعمل مع كل نسخ التطبيق، حتى نسخ الأندرويد القديمة.
--
-- نفس قواعد التطبيق الحالية:
--   • سعر الصنف: سعر الحجم المختار، أو سعر الخصم إن وُجد، أو السعر الأساسي.
--   • خصم العرض: نسبة الحملة من المجموع (مقرّب) إذا كانت الحملة فعّالة الآن.
--   • التوصيل: مجاني في الحملة إن فُعّل، وإلا: أول طلب مجاني، الثاني نصف السعر، ثم السعر كامل.
begin;

-- تأكد أن عمود الأصناف من نوع json/jsonb قبل أي تغيير
do $$
begin
  if (select data_type from information_schema.columns
      where table_schema = 'public' and table_name = 'orders' and column_name = 'items')
     not in ('json', 'jsonb') then
    raise exception 'نوع العمود orders.items غير متوقع — لم يتم تطبيق أي تغيير';
  end if;
end $$;

-- تفاصيل الحساب تُحفظ مع الطلب (للفاتورة وللأدمن)
alter table public.orders add column if not exists subtotal numeric;
alter table public.orders add column if not exists discount_amount numeric;
alter table public.orders add column if not exists delivery_fee numeric;

-- الحاسبة: تُرجع الأصناف بأسعارها الحقيقية والمجموع والخصم والتوصيل والإجمالي
create or replace function public._calculate_order(p_user_id uuid, p_items jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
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
  v_campaign_active boolean := false;
  v_campaign_pct numeric := 0;
  v_campaign_free boolean := false;
  v_base_fee numeric := 15;
  v_prev_orders int;
  v_discount numeric := 0;
  v_fee numeric;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'الطلب لا يحتوي على أصناف';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    -- الكمية: رقم صحيح من 1 إلى 9999
    if coalesce(v_item->>'quantity', '') !~ '^[0-9]{1,4}$' or (v_item->>'quantity')::int < 1 then
      raise exception 'كمية غير صحيحة للصنف %', coalesce(v_item->>'name', '');
    end if;
    v_qty := (v_item->>'quantity')::int;

    -- المنتج: برقمه إن وُجد، وإلا باسمه (للنسخ القديمة من التطبيق)
    v_found := false;
    if coalesce(v_item->>'product_id', '') <> '' then
      select p.id::text, p.name, p.price::numeric, p.discount_price::numeric, to_jsonb(p.sizes), coalesce(p.available, true)
        into v_pid, v_pname, v_price, v_discount_price, v_sizes, v_available
        from public.products p
       where p.id::text = v_item->>'product_id';
      v_found := found;
    end if;
    if not v_found then
      select p.id::text, p.name, p.price::numeric, p.discount_price::numeric, to_jsonb(p.sizes), coalesce(p.available, true)
        into v_pid, v_pname, v_price, v_discount_price, v_sizes, v_available
        from public.products p
       where p.name = v_item->>'name'
       order by coalesce(p.available, true) desc, p.created_at desc
       limit 1;
      v_found := found;
    end if;
    if not v_found or not v_available then
      raise exception 'الصنف "%" غير متوفر حالياً، يرجى حذفه من السلة', coalesce(v_pname, v_item->>'name', '');
    end if;

    -- السعر: الحجم المختار، أو سعر الخصم، أو السعر الأساسي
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

  -- إعدادات المتجر والحملة
  select coalesce(s.campaign_active, false)
           and s.campaign_start_date is not null and s.campaign_end_date is not null
           and now() between s.campaign_start_date::timestamptz and s.campaign_end_date::timestamptz,
         coalesce(s.campaign_discount_percentage, 0)::numeric,
         coalesce(s.campaign_free_delivery, false),
         coalesce(s.delivery_fee, 15)::numeric
    into v_campaign_active, v_campaign_pct, v_campaign_free, v_base_fee
    from public.app_settings s
   where s.id = 1;
  v_campaign_active := coalesce(v_campaign_active, false);
  v_base_fee := coalesce(v_base_fee, 15);

  if v_campaign_active then
    v_discount := round(v_subtotal * v_campaign_pct / 100);
  end if;

  -- التوصيل: أول طلب مجاني، الثاني نصف السعر، بعدها السعر كامل
  if v_campaign_active and v_campaign_free then
    v_fee := 0;
  else
    select count(*) into v_prev_orders from public.orders where user_id = p_user_id;
    v_fee := case
      when v_prev_orders = 0 then 0
      when v_prev_orders = 1 then v_base_fee * 0.5
      else v_base_fee
    end;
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
revoke all on function public._calculate_order(uuid, jsonb) from public, anon, authenticated;

-- قبل حفظ أي طلب جديد: استبدل الأسعار والإجمالي بالحساب الحقيقي
create or replace function public.price_new_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_calc jsonb;
begin
  v_calc := public._calculate_order(new.user_id, to_jsonb(new.items));
  new.items := v_calc->'items';
  new.subtotal := (v_calc->>'subtotal')::numeric;
  new.discount_amount := (v_calc->>'discount')::numeric;
  new.delivery_fee := (v_calc->>'delivery_fee')::numeric;
  new.total_amount := (v_calc->>'total')::numeric;
  return new;
end;
$$;
revoke all on function public.price_new_order() from public, anon, authenticated;

drop trigger if exists price_new_order on public.orders;
create trigger price_new_order
  before insert on public.orders
  for each row execute function public.price_new_order();

-- فحص ذاتي على منتج حقيقي (بدون إنشاء أي طلب). لو فشل، يُلغى كل ما سبق.
do $$
declare
  v_pid text;
  v_size text;
  v_res jsonb;
begin
  select p.id::text,
         case when jsonb_typeof(to_jsonb(p.sizes)) = 'array' and jsonb_array_length(to_jsonb(p.sizes)) > 0
              then to_jsonb(p.sizes)->0->>'name' end
    into v_pid, v_size
    from public.products p
   where coalesce(p.available, true)
   limit 1;
  if v_pid is not null then
    v_res := public._calculate_order(null, jsonb_build_array(
      jsonb_build_object('product_id', v_pid, 'quantity', 2, 'selectedSize', v_size)));
    raise notice 'الفحص الذاتي نجح: %', v_res;
  end if;
end $$;

commit;
