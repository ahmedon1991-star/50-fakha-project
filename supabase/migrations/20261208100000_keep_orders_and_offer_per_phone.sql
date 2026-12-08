-- ═══════════ حذف الحساب يحفظ الطلبات، وعرض التوصيل لكل رقم هاتف — 50 فاكهة ═══════════
begin;

-- 1) حذف الحساب كان يحذف كل طلبات الزبون (orders → profiles ON DELETE CASCADE)،
--    فيختفي من سجل المبيعات والإحصائيات. الآن تبقى الطلبات ويُفرَّغ user_id فقط.
alter table public.orders drop constraint if exists fk_orders_user_id;
alter table public.orders
  add constraint fk_orders_user_id foreign key (user_id) references public.profiles(id) on delete set null;

-- 2) حذف الحساب: يحذف الملف الشخصي وحساب الدخول، والطلبات تبقى
create or replace function public.delete_user()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول أولاً';
  end if;
  delete from public.profiles where id = auth.uid();
  delete from auth.users where id = auth.uid();
end;
$$;
revoke all on function public.delete_user() from public, anon;
grant execute on function public.delete_user() to authenticated;

-- 3) الطلبات السابقة للعرض: طلبات نفس الحساب، أو أي طلب بنفس رقم الهاتف
--    (آخر 9 أرقام، فـ 0912345678 و +249912345678 رقم واحد). الملغية لا تُحسب.
--    هكذا من يحذف حسابه ويسجل من جديد بنفس الرقم لا يأخذ عرض أول طلب مرة ثانية.
create or replace function public._previous_orders_count(p_user_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9) as phone9
      from public.profiles
     where id = p_user_id
  )
  select count(*)::int
    from public.orders o
   where o.status is distinct from 'ملغي'
     and (o.user_id = p_user_id
          or exists (select 1 from me
                      where length(me.phone9) = 9
                        and right(regexp_replace(coalesce(o.phone, ''), '\D', '', 'g'), 9) = me.phone9));
$$;
revoke all on function public._previous_orders_count(uuid) from public, anon, authenticated;

-- للسلة: يعرض للزبون نفس سعر التوصيل الذي سيحسبه السيرفر
create or replace function public.my_previous_orders_count()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select public._previous_orders_count(auth.uid());
$$;
revoke all on function public.my_previous_orders_count() from public, anon;
grant execute on function public.my_previous_orders_count() to authenticated;

-- 4) حاسبة الطلب تستخدم نفس العد (يُستبدل سطر العد فقط)
do $$
declare
  v_def text;
  v_new constant text := 'v_prev_orders := public._previous_orders_count(p_user_id);';
  v_old_a constant text := 'select count(*) into v_prev_orders from public.orders where user_id = p_user_id and status is distinct from ''ملغي'';';
  v_old_b constant text := 'select count(*) into v_prev_orders from public.orders where user_id = p_user_id;';
begin
  v_def := pg_get_functiondef('public._calculate_order(uuid, jsonb)'::regprocedure);
  if position(v_new in v_def) > 0 then
    raise notice 'Already applied';
  elsif position(v_old_a in v_def) > 0 then
    execute replace(v_def, v_old_a, v_new);
  elsif position(v_old_b in v_def) > 0 then
    execute replace(v_def, v_old_b, v_new);
  else
    raise exception 'لم يُعثر على سطر عد الطلبات في _calculate_order';
  end if;
end $$;

commit;

select
  (select confdeltype = 'n' from pg_constraint where conname = 'fk_orders_user_id') as orders_kept_on_delete,
  position('_previous_orders_count' in pg_get_functiondef('public._calculate_order(uuid, jsonb)'::regprocedure)) > 0 as offer_per_phone;
