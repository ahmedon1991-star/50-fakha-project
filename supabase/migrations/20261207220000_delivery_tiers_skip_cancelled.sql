-- ═══════════ التوصيل: الطلبات الملغية لا تُحسب — 50 فاكهة ═══════════
-- أول طلب مجاني والثاني بنصف السعر. قبل هذا التعديل كان الطلب الملغي يُحسب،
-- فالزبون الذي أُلغي طلبه الأول يفقد التوصيل المجاني.
-- يعدّل سطر العد فقط داخل الدالة _calculate_order (المعرّفة في
-- 20261207170000_server_side_order_pricing.sql) ويُبقي باقيها كما هو.
do $$
declare
  v_def text;
  v_old constant text := 'from public.orders where user_id = p_user_id;';
  v_new constant text := 'from public.orders where user_id = p_user_id and status is distinct from ''ملغي'';';
begin
  v_def := pg_get_functiondef('public._calculate_order(uuid, jsonb)'::regprocedure);
  if position(v_new in v_def) > 0 then
    raise notice 'Already applied';
    return;
  end if;
  if position(v_old in v_def) = 0 then
    raise exception 'لم يُعثر على سطر عد الطلبات في _calculate_order';
  end if;
  execute replace(v_def, v_old, v_new);
end $$;

select position('ملغي' in pg_get_functiondef('public._calculate_order(uuid, jsonb)'::regprocedure)) > 0 as cancelled_orders_skipped;
