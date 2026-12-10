-- ═══════════ الفروع — المرحلة ٥: التشغيل التلقائي — 50 فاكهة ═══════════
-- ١. مواعيد العمل: الطلبات بتتفتح وبتتقفل براها في مواعيد كل فرع.
--    الفتح أو القفل اليدوي بيفضل لحدي الميعاد الجاي.
-- ٢. تنبيه الطلبات المتأخرة: طلب "قيد الانتظار" أكتر من ١٠ دقايق بيرسل
--    إشعار لأدمن الفرع والمالك، مرة واحدة للطلب (دالة branch-jobs).
-- ٣. مسح الإيصالات: طلب "تم التوصيل" إيصالو بيتمسح بعد نهاية يوم التوصيل،
--    وأي طلب تاني بعد ٧ أيام. الطلب نفسو بيفضل، ومكتوب فيهو إنو الإيصال اتمسح.
-- الساعة بتوقيت السودان (Africa/Khartoum).
begin;

create extension if not exists pg_cron;

-- ─── الأعمدة ───
alter table public.branches
  add column if not exists auto_hours_enabled boolean not null default false,
  add column if not exists open_time time,
  add column if not exists close_time time,
  add column if not exists auto_applied_at timestamptz;

alter table public.orders
  add column if not exists delivered_at timestamptz,
  add column if not exists receipt_deleted_at timestamptz;

-- وقت التوصيل بيتسجل براهو، والعميل ما بيقدر يحدد الوقتين ديل
create or replace function public.set_order_times()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.delivered_at := null;
    new.receipt_deleted_at := null;
  elsif new.status is distinct from old.status then
    new.delivered_at := case when new.status = 'تم التوصيل' then now() end;
  end if;
  return new;
end;
$$;

drop trigger if exists set_order_times on public.orders;
create trigger set_order_times
  before insert or update on public.orders
  for each row execute function public.set_order_times();

-- ─── سجل التعديلات: التغييرات التلقائية بتظهر باسم "تلقائي" ───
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
    else v_row ->> 'name'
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

-- ─── ١. مواعيد العمل ───
-- آخر ميعاد فات (فتح أو قفل) هو البيحدد الحالة. لو الأدمن فتح أو قفل بإيدو
-- بعد الميعاد داك، ما بنغيّر حاجة لحدي الميعاد الجاي.
create or replace function public.apply_branch_hours()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  b record;
  v_now timestamptz := now();
  v_today date := (now() at time zone 'Africa/Khartoum')::date;
  v_open timestamptz;
  v_close timestamptz;
  v_changed integer := 0;
begin
  perform set_config('fakha.audit_actor', 'تلقائي (مواعيد العمل)', true);
  for b in
    select id, open_time, close_time, auto_applied_at, accepting_orders
      from public.branches
     where active and auto_hours_enabled
       and open_time is not null and close_time is not null
       and open_time <> close_time
  loop
    v_open := (v_today + b.open_time) at time zone 'Africa/Khartoum';
    if v_open > v_now then v_open := v_open - interval '1 day'; end if;
    v_close := (v_today + b.close_time) at time zone 'Africa/Khartoum';
    if v_close > v_now then v_close := v_close - interval '1 day'; end if;

    if b.auto_applied_at is null or b.auto_applied_at < greatest(v_open, v_close) then
      update public.branches
         set accepting_orders = (v_open > v_close),
             auto_applied_at = v_now
       where id = b.id;
      if b.accepting_orders is distinct from (v_open > v_close) then
        v_changed := v_changed + 1;
      end if;
    end if;
  end loop;
  return v_changed;
end;
$$;

-- ─── ٢. الطلبات المتأخرة ───
-- بترجع الطلبات المتأخرة الما اتنبه ليها، وبتسجلها عشان ما تتكرر.
create or replace function public.claim_late_orders(p_minutes integer default 10)
returns table (id text, order_number text, branch_id uuid, waiting_minutes integer, total_amount numeric)
language sql
security definer
set search_path = public
as $$
  with late as (
    select o.id::text as id, o.order_number, o.branch_id, o.created_at, o.total_amount::numeric as total_amount
      from public.orders o
     where o.status = 'قيد الانتظار'
       and o.created_at <= now() - make_interval(mins => p_minutes)
       and o.created_at > now() - interval '3 hours'
  ), claimed as (
    insert into public.order_admin_notifications (order_id)
    select 'late:' || late.id from late
    on conflict (order_id) do nothing
    returning order_id
  )
  select late.id, late.order_number, late.branch_id,
         floor(extract(epoch from now() - late.created_at) / 60)::integer,
         late.total_amount
    from late
    join claimed on claimed.order_id = 'late:' || late.id;
$$;

create or replace function public.has_late_orders(p_minutes integer default 10)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.orders o
     where o.status = 'قيد الانتظار'
       and o.created_at <= now() - make_interval(mins => p_minutes)
       and o.created_at > now() - interval '3 hours'
       and not exists (select 1 from public.order_admin_notifications n where n.order_id = 'late:' || o.id::text)
  );
$$;

-- ─── ٣. الإيصالات المستحقة للمسح ───
create or replace function public.receipts_due(p_limit integer default 200)
returns table (id text, transfer_receipt text)
language sql
stable
security definer
set search_path = public
as $$
  select o.id::text, o.transfer_receipt
    from public.orders o
   where o.receipt_deleted_at is null
     and coalesce(o.transfer_receipt, '') <> ''
     and (
       (o.status = 'تم التوصيل'
        and coalesce(o.delivered_at, o.created_at)
            < ((now() at time zone 'Africa/Khartoum')::date::timestamp at time zone 'Africa/Khartoum'))
       or (o.status <> 'تم التوصيل' and o.created_at < now() - interval '7 days')
     )
   order by o.created_at
   limit greatest(1, least(p_limit, 500));
$$;

create or replace function public.mark_receipts_deleted(p_ids text[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.orders
     set receipt_deleted_at = now()
   where id::text = any (p_ids)
     and receipt_deleted_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.apply_branch_hours() from public, anon, authenticated;
revoke all on function public.claim_late_orders(integer) from public, anon, authenticated;
revoke all on function public.has_late_orders(integer) from public, anon, authenticated;
revoke all on function public.receipts_due(integer) from public, anon, authenticated;
revoke all on function public.mark_receipts_deleted(text[]) from public, anon, authenticated;
grant execute on function public.claim_late_orders(integer) to service_role;
grant execute on function public.receipts_due(integer) to service_role;
grant execute on function public.mark_receipts_deleted(text[]) to service_role;

-- ─── تشغيل دالة branch-jobs (بس لو في شغل) ───
create or replace function public.run_branch_jobs(p_task text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_task = 'late' and not public.has_late_orders() then
    return;
  end if;
  if p_task = 'receipts' and not exists (select 1 from public.receipts_due(1)) then
    return;
  end if;
  perform net.http_post(
    url := 'https://bxfxwzthalglvcsbkwfo.supabase.co/functions/v1/branch-jobs',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := jsonb_build_object('task', p_task),
    timeout_milliseconds := 20000
  );
end;
$$;

revoke all on function public.run_branch_jobs(text) from public, anon, authenticated;

-- ─── الجدولة ───
select cron.unschedule(jobid) from cron.job
 where jobname in ('fakha-branch-hours', 'fakha-late-orders', 'fakha-receipts');
select cron.schedule('fakha-branch-hours', '* * * * *', 'select public.apply_branch_hours()');
select cron.schedule('fakha-late-orders', '*/2 * * * *', $$select public.run_branch_jobs('late')$$);
select cron.schedule('fakha-receipts', '17 * * * *', $$select public.run_branch_jobs('receipts')$$);

commit;

select
  (select count(*) from cron.job where jobname like 'fakha-%') = 3 as jobs_ok,
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'branches'
      and column_name in ('auto_hours_enabled', 'open_time', 'close_time', 'auto_applied_at')) = 4 as branch_cols_ok,
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'orders'
      and column_name in ('delivered_at', 'receipt_deleted_at')) = 2 as order_cols_ok,
  not has_function_privilege('anon', 'public.receipts_due(integer)', 'execute') as receipts_private,
  not has_function_privilege('authenticated', 'public.claim_late_orders(integer)', 'execute') as late_private;
