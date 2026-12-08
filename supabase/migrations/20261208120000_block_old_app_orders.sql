-- النسخ القديمة من التطبيق (قبل ديسمبر 2026) ما فيها تنبيه التحديث، ولا تستقبل
-- تحديثات حالة الطلب. هذه النسخ ترسل أصناف السلة بدون الحقل product_id،
-- بينما الموقع والتطبيق الجديد يرسلانه دائماً (حتى لو قيمته null).
-- لذلك نرفض طلب النسخة القديمة برسالة تظهر للعميل في صفحة السلة وتطلب منه التحديث.
-- يعمل هذا المشغّل قبل price_new_order (المشغّلات تُنفَّذ بالترتيب الأبجدي)،
-- لأن price_new_order يعيد كتابة الأصناف ويضيف product_id.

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
      message = 'نسختك من التطبيق قديمة 🙏 احذف التطبيق وحمّل النسخة الجديدة من الرابط: github.com/ahmedon1991-star/50-fakha-project/releases/latest/download/50-fakha.apk';
  end if;
  return new;
end;
$$;
revoke all on function public.block_old_app_orders() from public, anon, authenticated;

drop trigger if exists block_old_app_orders on public.orders;
create trigger block_old_app_orders
  before insert on public.orders
  for each row execute function public.block_old_app_orders();

select exists (
  select 1 from pg_trigger
   where tgname = 'block_old_app_orders'
     and tgrelid = 'public.orders'::regclass
) as old_app_orders_blocked;
