-- ═══════════ إشعار الأدمن بالطلب الجديد مرة واحدة فقط — 50 فاكهة ═══════════
-- دالة notify-admin رابطها مفتوح، فصارت تقرأ الطلب من قاعدة البيانات بنفسها
-- وتسجل هنا كل طلب أرسلت إشعاره، فما يقدر أحد يكرر الإشعار لنفس الطلب.
-- الدالة وحدها (بمفتاح service role) تقرأ وتكتب في هذا الجدول.
begin;

create table if not exists public.order_admin_notifications (
  order_id text primary key,
  notified_at timestamptz not null default now()
);

alter table public.order_admin_notifications enable row level security;
revoke all on public.order_admin_notifications from anon, authenticated;
grant select, insert, delete on public.order_admin_notifications to service_role;

commit;
