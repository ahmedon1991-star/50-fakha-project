-- New orders and status changes now reach the admin and the customer only
-- through Realtime postgres_changes (protected by RLS), so make sure the
-- orders table is part of the Realtime publication.
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'orders') then
    alter publication supabase_realtime add table public.orders;
  end if;
end $$;
