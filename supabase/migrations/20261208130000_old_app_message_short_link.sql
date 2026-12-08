-- رسالة التحديث للنسخة القديمة: رابط قصير لصفحة /app في الموقع بدل رابط GitHub الطويل،
-- لأن النسخة القديمة تعرض الرسالة نصاً عادياً لا يمكن الضغط عليه.

create or replace function public.block_old_app_orders()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if jsonb_typeof(to_jsonb(new.items)) = 'array'
     and exists (
       select 1
         from jsonb_array_elements(to_jsonb(new.items)) i
        where jsonb_typeof(i) <> 'object' or not (i ? 'product_id')
     )
  then
    raise exception using
      errcode = 'P0001',
      message = 'نسختك من التطبيق قديمة 🙏 لتحميل النسخة الجديدة افتح المتصفح واكتب: five0-fakha-project.onrender.com/app';
  end if;
  return new;
end;
$$;
revoke all on function public.block_old_app_orders() from public, anon, authenticated;

select position('onrender.com/app' in pg_get_functiondef('public.block_old_app_orders()'::regprocedure)) > 0 as short_link_set;
