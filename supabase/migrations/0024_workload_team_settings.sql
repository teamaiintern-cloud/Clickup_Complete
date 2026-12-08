-- Read-only, co-member workload projection. Personal list, notification, and focus
-- preferences remain private; only capacity scheduling fields are returned.
create or replace function public.list_workspace_workload_settings(p_workspace_id uuid)
returns table (
  user_id uuid,
  daily_capacity_minutes integer,
  workday_start_minutes integer,
  workday_end_minutes integer,
  time_off_dates date[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    settings.user_id,
    settings.daily_capacity_minutes,
    settings.workday_start_minutes,
    settings.workday_end_minutes,
    settings.time_off_dates
  from public.user_workspace_settings settings
  where settings.workspace_id = p_workspace_id
    and p_workspace_id in (select public.current_workspace_ids());
$$;

revoke all on function public.list_workspace_workload_settings(uuid) from public, anon;
grant execute on function public.list_workspace_workload_settings(uuid) to authenticated;
