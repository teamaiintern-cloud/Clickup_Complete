-- Dashboard insert was rejected during INSERT ... RETURNING because the select
-- policy called a STABLE function that cannot see the new row. The select rule
-- is now inline. Private dashboards stay limited to the creator and grants.
-- No USING (true).

create table if not exists public.dashboard_access (
  dashboard_id uuid not null references public.dashboards(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  granted_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (dashboard_id, user_id)
);

create index if not exists dashboard_access_user_idx
  on public.dashboard_access (user_id, dashboard_id);

create or replace function public.dashboard_is_owner_or_admin(p_dashboard_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.dashboards%rowtype;
begin
  if p_dashboard_id is null or auth.uid() is null then
    return false;
  end if;
  select * into v from public.dashboards d where d.id = p_dashboard_id;
  if v.id is null then
    return false;
  end if;
  if v.workspace_id not in (select public.current_workspace_ids()) then
    return false;
  end if;
  return v.created_by = auth.uid() or public.is_workspace_admin(v.workspace_id);
end;
$$;

create or replace function public.dashboard_can_read(p_dashboard_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.dashboards%rowtype;
begin
  if p_dashboard_id is null or auth.uid() is null then
    return false;
  end if;
  select * into v from public.dashboards d where d.id = p_dashboard_id;
  if v.id is null then
    return false;
  end if;
  if v.workspace_id not in (select public.current_workspace_ids()) then
    return false;
  end if;
  if v.created_by = auth.uid() then
    return true;
  end if;
  if exists (
    select 1
    from public.dashboard_access a
    where a.dashboard_id = v.id
      and a.user_id = auth.uid()
  ) then
    return true;
  end if;
  return v.is_private = false;
end;
$$;

create or replace function public.dashboard_can_write(p_dashboard_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return public.dashboard_is_owner_or_admin(p_dashboard_id);
end;
$$;

revoke all on function public.dashboard_is_owner_or_admin(uuid) from public, anon;
revoke all on function public.dashboard_can_read(uuid) from public, anon;
revoke all on function public.dashboard_can_write(uuid) from public, anon;
grant execute on function public.dashboard_is_owner_or_admin(uuid) to authenticated;
grant execute on function public.dashboard_can_read(uuid) to authenticated;
grant execute on function public.dashboard_can_write(uuid) to authenticated;

alter table public.dashboard_access enable row level security;

drop policy if exists dashboards_select on public.dashboards;
create policy dashboards_select on public.dashboards
  for select to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (
      created_by = auth.uid()
      or is_private = false
      or exists (
        select 1
        from public.dashboard_access a
        where a.dashboard_id = id
          and a.user_id = auth.uid()
      )
    )
  );

drop policy if exists dashboards_insert on public.dashboards;
create policy dashboards_insert on public.dashboards
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
  );

drop policy if exists dashboards_update on public.dashboards;
create policy dashboards_update on public.dashboards
  for update to authenticated
  using (created_by = auth.uid() or public.is_workspace_admin(workspace_id))
  with check (created_by = auth.uid() or public.is_workspace_admin(workspace_id));

drop policy if exists dashboards_delete on public.dashboards;
create policy dashboards_delete on public.dashboards
  for delete to authenticated
  using (created_by = auth.uid() or public.is_workspace_admin(workspace_id));

drop policy if exists dashboard_access_select on public.dashboard_access;
create policy dashboard_access_select on public.dashboard_access
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.dashboard_is_owner_or_admin(dashboard_id)
  );

drop policy if exists dashboard_access_insert on public.dashboard_access;
create policy dashboard_access_insert on public.dashboard_access
  for insert to authenticated
  with check (
    granted_by = auth.uid()
    and public.dashboard_is_owner_or_admin(dashboard_id)
    and exists (
      select 1
      from public.workspace_members wm
      join public.dashboards d on d.id = dashboard_id
      where wm.workspace_id = d.workspace_id
        and wm.user_id = dashboard_access.user_id
    )
  );

drop policy if exists dashboard_access_delete on public.dashboard_access;
create policy dashboard_access_delete on public.dashboard_access
  for delete to authenticated
  using (public.dashboard_is_owner_or_admin(dashboard_id));

revoke all on table public.dashboard_access from anon, authenticated;
grant select, insert, delete on table public.dashboard_access to authenticated;
