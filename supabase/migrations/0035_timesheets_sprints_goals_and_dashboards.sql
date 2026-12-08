-- 0035_timesheets_sprints_goals_and_dashboards.sql
-- Phase 5: Weekly timesheet approvals & lock, Sprint rollover + points split,
-- Goal auto-rollup targets + check-ins, Teams upgrades, and Dashboard aggregate RPCs.
-- Additive & idempotent. Zero USING (true) / WITH CHECK (true).

-- ---------------------------------------------------------------
-- 1. Teams upgrades
-- ---------------------------------------------------------------
alter table public.teams
  add column if not exists description text not null default '',
  add column if not exists color text not null default '#5F55EE',
  add column if not exists ai_standup text not null default '',
  add column if not exists ai_standup_at timestamptz;

drop policy if exists teams_update on public.teams;
create policy teams_update on public.teams
  for update to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (created_by = auth.uid() or public.is_workspace_admin(workspace_id))
  )
  with check (
    workspace_id in (select public.current_workspace_ids())
    and (created_by = auth.uid() or public.is_workspace_admin(workspace_id))
  );

grant update on table public.teams to authenticated;

-- ---------------------------------------------------------------
-- 2. Weekly Timesheets approval state machine
-- ---------------------------------------------------------------
create table if not exists public.timesheets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  week_start date not null,
  status text not null default 'draft',
  submitted_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text not null default '',
  hourly_rate numeric(10, 2) not null default 0,
  budget_minutes integer not null default 2400,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint timesheets_status_check check (status in ('draft', 'submitted', 'approved', 'rejected')),
  constraint timesheets_review_note_len check (char_length(review_note) <= 1000),
  constraint timesheets_budget_check check (budget_minutes >= 0 and budget_minutes <= 10080),
  constraint timesheets_rate_check check (hourly_rate >= 0 and hourly_rate <= 100000),
  constraint timesheets_unique_week unique (workspace_id, user_id, week_start)
);

create index if not exists timesheets_workspace_week_idx
  on public.timesheets (workspace_id, week_start desc);
create index if not exists timesheets_user_week_idx
  on public.timesheets (user_id, week_start desc);

alter table public.time_entries
  add column if not exists timesheet_id uuid references public.timesheets(id) on delete set null,
  add column if not exists hourly_rate numeric(10, 2) not null default 0;

drop trigger if exists timesheets_set_updated_at on public.timesheets;
create trigger timesheets_set_updated_at
  before update on public.timesheets
  for each row execute function public.set_updated_at();

create or replace function public.protect_timesheets_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'approved' and not public.is_workspace_admin(old.workspace_id) then
      raise exception 'Approved timesheets cannot be deleted';
    end if;
    return old;
  end if;

  if old.status = 'approved' and not public.is_workspace_admin(old.workspace_id) then
    raise exception 'Approved timesheets are locked and cannot be edited';
  end if;

  if new.status in ('approved', 'rejected')
     and new.status is distinct from old.status
     and not public.is_workspace_admin(new.workspace_id) then
    raise exception 'Only a workspace admin can approve or reject timesheets';
  end if;

  if new.status = 'submitted' and old.status is distinct from 'submitted' then
    new.submitted_at := coalesce(new.submitted_at, now());
  end if;

  if new.status in ('approved', 'rejected') and new.status is distinct from old.status then
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  end if;

  return new;
end;
$$;

drop trigger if exists timesheets_protect_approval on public.timesheets;
create trigger timesheets_protect_approval
  before update or delete on public.timesheets
  for each row execute function public.protect_timesheets_approval();

create or replace function public.sync_time_entries_with_timesheet()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    perform set_config('clickup.timesheet_sync', '1', true);
    update public.time_entries te
      set status = new.status,
          timesheet_id = new.id
      where te.workspace_id = new.workspace_id
        and te.user_id = new.user_id
        and te.started_at >= (new.week_start::timestamp at time zone 'UTC')
        and te.started_at < ((new.week_start + 7)::timestamp at time zone 'UTC');
  end if;
  return new;
end;
$$;

drop trigger if exists timesheets_sync_entries on public.timesheets;
create trigger timesheets_sync_entries
  after update of status on public.timesheets
  for each row execute function public.sync_time_entries_with_timesheet();

create or replace function public.protect_approved_time()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_uid uuid;
  v_start timestamptz;
  v_ts_id uuid;
begin
  if coalesce(current_setting('clickup.timesheet_sync', true), '') = '1' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op = 'DELETE' then
    v_ws := old.workspace_id;
    v_uid := old.user_id;
    v_start := old.started_at;
    v_ts_id := old.timesheet_id;
    if old.status = 'approved' and not public.is_workspace_admin(v_ws) then
      raise exception 'Approved time entries cannot be deleted';
    end if;
    if not public.is_workspace_admin(v_ws) and exists (
      select 1 from public.timesheets ts
      where ts.workspace_id = v_ws
        and ts.user_id = v_uid
        and ts.status = 'approved'
        and (
          ts.id = v_ts_id
          or (v_start >= (ts.week_start::timestamp at time zone 'UTC')
              and v_start < ((ts.week_start + 7)::timestamp at time zone 'UTC'))
        )
    ) then
      raise exception 'Time entry belongs to an approved timesheet and is locked';
    end if;
    return old;
  end if;

  v_ws := new.workspace_id;
  v_uid := new.user_id;
  v_start := new.started_at;
  v_ts_id := new.timesheet_id;

  if tg_op = 'UPDATE' then
    if old.status = 'approved' and not public.is_workspace_admin(old.workspace_id) then
      raise exception 'Approved time entries cannot be edited';
    end if;
    if new.status = 'approved' and not public.is_workspace_admin(new.workspace_id) then
      raise exception 'Only an admin can approve time';
    end if;
    if new.status = 'rejected' and old.status is distinct from 'rejected' and not public.is_workspace_admin(new.workspace_id) then
      raise exception 'Only an admin can reject time';
    end if;
  end if;

  if not public.is_workspace_admin(v_ws) and exists (
    select 1 from public.timesheets ts
    where ts.workspace_id = v_ws
      and ts.user_id = v_uid
      and ts.status = 'approved'
      and (
        ts.id = v_ts_id
        or (v_start >= (ts.week_start::timestamp at time zone 'UTC')
            and v_start < ((ts.week_start + 7)::timestamp at time zone 'UTC'))
      )
  ) then
    raise exception 'Week timesheet is already approved and locked';
  end if;

  return new;
end;
$$;

drop trigger if exists time_entries_protect_approved on public.time_entries;
create trigger time_entries_protect_approved
  before insert or update or delete on public.time_entries
  for each row execute function public.protect_approved_time();

alter table public.timesheets enable row level security;

drop policy if exists timesheets_select on public.timesheets;
create policy timesheets_select on public.timesheets
  for select to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (user_id = auth.uid() or public.is_workspace_admin(workspace_id))
  );

drop policy if exists timesheets_insert on public.timesheets;
create policy timesheets_insert on public.timesheets
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
    and status in ('draft', 'submitted')
  );

drop policy if exists timesheets_update on public.timesheets;
create policy timesheets_update on public.timesheets
  for update to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (
      public.is_workspace_admin(workspace_id)
      or (user_id = auth.uid() and status <> 'approved' and public.can_write_workspace(workspace_id))
    )
  )
  with check (
    workspace_id in (select public.current_workspace_ids())
    and (
      public.is_workspace_admin(workspace_id)
      or (user_id = auth.uid() and status in ('draft', 'submitted') and public.can_write_workspace(workspace_id))
    )
  );

drop policy if exists timesheets_delete on public.timesheets;
create policy timesheets_delete on public.timesheets
  for delete to authenticated
  using (
    public.is_workspace_admin(workspace_id)
    or (user_id = auth.uid() and status = 'draft' and public.can_write_workspace(workspace_id))
  );

revoke all on table public.timesheets from anon, authenticated;
grant select, insert, update, delete on table public.timesheets to authenticated;

-- ---------------------------------------------------------------
-- 3. Sprints lifecycle, per-assignee points, and rollover RPC
-- ---------------------------------------------------------------
alter table public.sprints
  add column if not exists status text not null default 'planned',
  add column if not exists velocity_points integer not null default 0,
  add column if not exists goal text not null default '';

alter table public.sprints drop constraint if exists sprints_status_check;
alter table public.sprints
  add constraint sprints_status_check check (status in ('planned', 'active', 'completed'));

alter table public.sprint_tasks
  add column if not exists assignee_points jsonb not null default '{}'::jsonb;

create or replace function public.rollover_sprint_tasks(
  p_from_sprint_id uuid,
  p_to_sprint_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from_ws uuid;
  v_to_ws uuid;
  v_done_points integer := 0;
  v_moved integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select f.workspace_id into v_from_ws
  from public.sprints s
  join public.sprint_folders f on f.id = s.folder_id
  where s.id = p_from_sprint_id;

  if v_from_ws is null or not public.can_write_workspace(v_from_ws) then
    raise exception 'Access denied to source sprint';
  end if;

  if p_to_sprint_id is not null then
    select f.workspace_id into v_to_ws
    from public.sprints s
    join public.sprint_folders f on f.id = s.folder_id
    where s.id = p_to_sprint_id;

    if v_to_ws is null or v_to_ws <> v_from_ws then
      raise exception 'Target sprint must belong to the same workspace';
    end if;
    if p_to_sprint_id = p_from_sprint_id then
      raise exception 'Target sprint must be different from source sprint';
    end if;
  end if;

  select coalesce(sum(st.points), 0)::int into v_done_points
  from public.sprint_tasks st
  join public.tasks t on t.id = st.task_id
  where st.sprint_id = p_from_sprint_id
    and t.status = 'completed'
    and t.deleted_at is null;

  update public.sprints
    set status = 'completed',
        velocity_points = v_done_points
    where id = p_from_sprint_id;

  if p_to_sprint_id is not null then
    with unfinished as (
      select st.task_id, st.points, st.assignee_points
      from public.sprint_tasks st
      join public.tasks t on t.id = st.task_id
      where st.sprint_id = p_from_sprint_id
        and coalesce(t.status, 'todo') <> 'completed'
        and t.deleted_at is null
    ),
    ins as (
      insert into public.sprint_tasks (sprint_id, task_id, points, assignee_points)
      select p_to_sprint_id, u.task_id, u.points, u.assignee_points
      from unfinished u
      on conflict (sprint_id, task_id) do nothing
      returning task_id
    ),
    del as (
      delete from public.sprint_tasks st
      where st.sprint_id = p_from_sprint_id
        and st.task_id in (select u.task_id from unfinished u)
      returning st.task_id
    )
    select count(*)::int into v_moved from del;
  end if;

  return jsonb_build_object(
    'moved_count', v_moved,
    'completed_points', v_done_points
  );
end;
$$;

revoke all on function public.rollover_sprint_tasks(uuid, uuid) from public, anon;
grant execute on function public.rollover_sprint_tasks(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------
-- 4. Goals auto-rollup targets & check-ins
-- ---------------------------------------------------------------
alter table public.goals
  add column if not exists description text not null default '',
  add column if not exists check_ins jsonb not null default '[]'::jsonb,
  add column if not exists color text not null default '#5F55EE';

alter table public.goal_targets
  add column if not exists source_list_id uuid references public.lists(id) on delete set null,
  add column if not exists source_folder_id uuid references public.folders(id) on delete set null,
  add column if not exists source_space_id uuid references public.spaces(id) on delete set null,
  add column if not exists auto_rollup boolean not null default false;

alter table public.goal_targets drop constraint if exists goal_targets_kind_check;
alter table public.goal_targets
  add constraint goal_targets_kind_check
  check (kind in ('number', 'currency', 'boolean', 'task', 'milestone', 'list', 'folder', 'space'));

create or replace function public.compute_goal_rollup(p_goal_id uuid)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_t public.goal_targets%rowtype;
  v_total integer;
  v_done integer;
  v_sum numeric := 0;
  v_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  select g.workspace_id into v_ws from public.goals g where g.id = p_goal_id;
  if v_ws is null or v_ws not in (select public.current_workspace_ids()) then
    raise exception 'Goal not found';
  end if;

  for v_t in select * from public.goal_targets where goal_id = p_goal_id loop
    if v_t.source_list_id is not null then
      select count(*)::int, count(*) filter (where status = 'completed')::int
      into v_total, v_done
      from public.tasks
      where list_id = v_t.source_list_id and deleted_at is null;
      if public.can_write_workspace(v_ws) then
        update public.goal_targets
          set target_value = greatest(v_total, 1), current_value = v_done
          where id = v_t.id;
      end if;
      v_t.target_value := greatest(v_total, 1);
      v_t.current_value := v_done;
    elsif v_t.source_folder_id is not null then
      select count(*)::int, count(*) filter (where t.status = 'completed')::int
      into v_total, v_done
      from public.tasks t
      join public.lists l on l.id = t.list_id
      where l.folder_id = v_t.source_folder_id and t.deleted_at is null;
      if public.can_write_workspace(v_ws) then
        update public.goal_targets
          set target_value = greatest(v_total, 1), current_value = v_done
          where id = v_t.id;
      end if;
      v_t.target_value := greatest(v_total, 1);
      v_t.current_value := v_done;
    elsif v_t.source_space_id is not null then
      select count(*)::int, count(*) filter (where t.status = 'completed')::int
      into v_total, v_done
      from public.tasks t
      join public.lists l on l.id = t.list_id
      where l.space_id = v_t.source_space_id and t.deleted_at is null;
      if public.can_write_workspace(v_ws) then
        update public.goal_targets
          set target_value = greatest(v_total, 1), current_value = v_done
          where id = v_t.id;
      end if;
      v_t.target_value := greatest(v_total, 1);
      v_t.current_value := v_done;
    elsif v_t.task_id is not null and v_t.kind in ('task', 'milestone') then
      select case when status = 'completed' then 1 else 0 end into v_done
      from public.tasks where id = v_t.task_id and deleted_at is null;
      if public.can_write_workspace(v_ws) then
        update public.goal_targets
          set target_value = 1, current_value = coalesce(v_done, 0)
          where id = v_t.id;
      end if;
      v_t.target_value := 1;
      v_t.current_value := coalesce(v_done, 0);
    end if;

    v_count := v_count + 1;
    v_sum := v_sum + least(1, greatest(0, coalesce(v_t.current_value, 0) / greatest(coalesce(v_t.target_value, 1), 1)));
  end loop;

  if v_count = 0 then
    return 0;
  end if;
  return round((v_sum / v_count) * 100, 1);
end;
$$;

revoke all on function public.compute_goal_rollup(uuid) from public, anon;
grant execute on function public.compute_goal_rollup(uuid) to authenticated;

-- ---------------------------------------------------------------
-- 5. Dashboards freeform layout & aggregate SQL metrics RPC
-- ---------------------------------------------------------------
alter table public.dashboard_widgets
  add column if not exists layout jsonb not null default '{"x":0,"y":0,"w":6,"h":4}'::jsonb;

alter table public.dashboard_widgets drop constraint if exists dashboard_widgets_kind_check;
alter table public.dashboard_widgets
  add constraint dashboard_widgets_kind_check check (
    kind in (
      'bar', 'line', 'pie', 'calculation', 'task_list', 'assignee',
      'priority', 'status', 'tag', 'burndown', 'velocity', 'tracked_time',
      'pie_status', 'pie_priority', 'line_created', 'area_cumulative',
      'battery', 'calc_completed', 'calc_overdue', 'calc_billable',
      'sprint_velocity', 'sprint_burndown', 'sprint_burnup',
      'time_reporting', 'workload', 'recent_activity',
      'markdown', 'embed', 'ai_summary'
    )
  );

create or replace function public.dashboard_metrics(
  p_workspace_id uuid,
  p_filter_status text default '',
  p_filter_assignee uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_total integer := 0;
  v_open integer := 0;
  v_completed integer := 0;
  v_overdue integer := 0;
  v_by_status jsonb := '[]'::jsonb;
  v_by_priority jsonb := '[]'::jsonb;
  v_by_assignee jsonb := '[]'::jsonb;
  v_created_series jsonb := '[]'::jsonb;
  v_time_minutes numeric := 0;
  v_billable_amount numeric := 0;
  v_time_by_user jsonb := '[]'::jsonb;
  v_sprint_velocity jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or p_workspace_id not in (select public.current_workspace_ids()) then
    raise exception 'Access denied to workspace metrics';
  end if;

  with visible_tasks as (
    select t.id, t.task_name, coalesce(nullif(t.status, ''), 'todo') as status,
           coalesce(nullif(t.priority, ''), 'none') as priority,
           t.due_date, t.created_at
    from public.tasks t
    join public.lists l on l.id = t.list_id
    join public.spaces s on s.id = l.space_id
    where s.workspace_id = p_workspace_id
      and t.deleted_at is null
      and (
        t.is_private = false
        or t.creator_id = auth.uid()
        or exists (select 1 from public.task_assignees ta where ta.task_id = t.id and ta.user_id = auth.uid())
      )
      and (coalesce(p_filter_status, '') = '' or t.status = p_filter_status)
      and (
        p_filter_assignee is null
        or exists (select 1 from public.task_assignees ta2 where ta2.task_id = t.id and ta2.user_id = p_filter_assignee)
      )
  )
  select
    count(*)::int,
    count(*) filter (where status <> 'completed')::int,
    count(*) filter (where status = 'completed')::int,
    count(*) filter (where status <> 'completed' and due_date is not null and due_date < now())::int
  into v_total, v_open, v_completed, v_overdue
  from visible_tasks;

  with visible_tasks as (
    select t.id, coalesce(nullif(t.status, ''), 'todo') as status
    from public.tasks t
    join public.lists l on l.id = t.list_id
    join public.spaces s on s.id = l.space_id
    where s.workspace_id = p_workspace_id
      and t.deleted_at is null
      and (
        t.is_private = false
        or t.creator_id = auth.uid()
        or exists (select 1 from public.task_assignees ta where ta.task_id = t.id and ta.user_id = auth.uid())
      )
      and (coalesce(p_filter_status, '') = '' or t.status = p_filter_status)
      and (
        p_filter_assignee is null
        or exists (select 1 from public.task_assignees ta2 where ta2.task_id = t.id and ta2.user_id = p_filter_assignee)
      )
  )
  select coalesce(jsonb_agg(jsonb_build_object('key', status, 'count', cnt) order by cnt desc), '[]'::jsonb)
  into v_by_status
  from (select status, count(*)::int as cnt from visible_tasks group by status) x;

  with visible_tasks as (
    select t.id, coalesce(nullif(t.priority, ''), 'none') as priority
    from public.tasks t
    join public.lists l on l.id = t.list_id
    join public.spaces s on s.id = l.space_id
    where s.workspace_id = p_workspace_id
      and t.deleted_at is null
      and (
        t.is_private = false
        or t.creator_id = auth.uid()
        or exists (select 1 from public.task_assignees ta where ta.task_id = t.id and ta.user_id = auth.uid())
      )
      and (coalesce(p_filter_status, '') = '' or t.status = p_filter_status)
      and (
        p_filter_assignee is null
        or exists (select 1 from public.task_assignees ta2 where ta2.task_id = t.id and ta2.user_id = p_filter_assignee)
      )
  )
  select coalesce(jsonb_agg(jsonb_build_object('key', priority, 'count', cnt) order by cnt desc), '[]'::jsonb)
  into v_by_priority
  from (select priority, count(*)::int as cnt from visible_tasks group by priority) x;

  with visible_tasks as (
    select t.id
    from public.tasks t
    join public.lists l on l.id = t.list_id
    join public.spaces s on s.id = l.space_id
    where s.workspace_id = p_workspace_id
      and t.deleted_at is null
      and (
        t.is_private = false
        or t.creator_id = auth.uid()
        or exists (select 1 from public.task_assignees ta where ta.task_id = t.id and ta.user_id = auth.uid())
      )
      and (coalesce(p_filter_status, '') = '' or t.status = p_filter_status)
      and (
        p_filter_assignee is null
        or exists (select 1 from public.task_assignees ta2 where ta2.task_id = t.id and ta2.user_id = p_filter_assignee)
      )
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', uid, 'name', uname, 'count', cnt) order by cnt desc), '[]'::jsonb)
  into v_by_assignee
  from (
    select ta.user_id as uid,
           coalesce(nullif(p.full_name, ''), p.email, 'Member') as uname,
           count(*)::int as cnt
    from visible_tasks vt
    join public.task_assignees ta on ta.task_id = vt.id
    left join public.profiles p on p.id = ta.user_id
    group by ta.user_id, p.full_name, p.email
  ) x;

  with visible_tasks as (
    select date_trunc('day', t.created_at)::date as day, t.status
    from public.tasks t
    join public.lists l on l.id = t.list_id
    join public.spaces s on s.id = l.space_id
    where s.workspace_id = p_workspace_id
      and t.deleted_at is null
      and (
        t.is_private = false
        or t.creator_id = auth.uid()
        or exists (select 1 from public.task_assignees ta where ta.task_id = t.id and ta.user_id = auth.uid())
      )
  )
  select coalesce(jsonb_agg(jsonb_build_object('day', day, 'created', created, 'completed', done) order by day asc), '[]'::jsonb)
  into v_created_series
  from (
    select day, count(*)::int as created, count(*) filter (where status = 'completed')::int as done
    from visible_tasks
    group by day
    order by day desc
    limit 14
  ) x;

  select
    coalesce(round(sum(extract(epoch from (coalesce(te.ended_at, now()) - te.started_at)) / 60.0), 1), 0),
    coalesce(round(sum(
      case when te.billable
        then (extract(epoch from (coalesce(te.ended_at, now()) - te.started_at)) / 3600.0) * greatest(te.hourly_rate, 0)
        else 0 end
    ), 2), 0)
  into v_time_minutes, v_billable_amount
  from public.time_entries te
  where te.workspace_id = p_workspace_id
    and (te.user_id = auth.uid() or public.is_workspace_admin(p_workspace_id));

  select coalesce(jsonb_agg(jsonb_build_object('user_id', uid, 'name', uname, 'minutes', mins) order by mins desc), '[]'::jsonb)
  into v_time_by_user
  from (
    select te.user_id as uid,
           coalesce(nullif(p.full_name, ''), p.email, 'Member') as uname,
           round(sum(extract(epoch from (coalesce(te.ended_at, now()) - te.started_at)) / 60.0), 1) as mins
    from public.time_entries te
    left join public.profiles p on p.id = te.user_id
    where te.workspace_id = p_workspace_id
      and (te.user_id = auth.uid() or public.is_workspace_admin(p_workspace_id))
    group by te.user_id, p.full_name, p.email
  ) x;

  select coalesce(jsonb_agg(jsonb_build_object('name', sname, 'committed', committed, 'completed', completed) order by created_at asc), '[]'::jsonb)
  into v_sprint_velocity
  from (
    select s.name as sname,
           s.created_at,
           coalesce(sum(st.points), 0)::int as committed,
           coalesce(sum(st.points) filter (where t.status = 'completed'), 0)::int as completed
    from public.sprints s
    join public.sprint_folders sf on sf.id = s.folder_id
    left join public.sprint_tasks st on st.sprint_id = s.id
    left join public.tasks t on t.id = st.task_id and t.deleted_at is null
    where sf.workspace_id = p_workspace_id
    group by s.id, s.name, s.created_at
    order by s.created_at desc
    limit 8
  ) x;

  return jsonb_build_object(
    'total', v_total,
    'open', v_open,
    'completed', v_completed,
    'overdue', v_overdue,
    'by_status', v_by_status,
    'by_priority', v_by_priority,
    'by_assignee', v_by_assignee,
    'created_series', v_created_series,
    'time_tracked_minutes', v_time_minutes,
    'billable_amount', v_billable_amount,
    'time_by_user', v_time_by_user,
    'sprint_velocity', v_sprint_velocity
  );
end;
$$;

revoke all on function public.dashboard_metrics(uuid, text, uuid) from public, anon;
grant execute on function public.dashboard_metrics(uuid, text, uuid) to authenticated;

-- ---------------------------------------------------------------
-- 6. Realtime publication + REPLICA IDENTITY FULL
-- ---------------------------------------------------------------
alter table public.timesheets replica identity full;
alter table public.dashboard_widgets replica identity full;
alter table public.sprints replica identity full;
alter table public.goals replica identity full;
alter table public.goal_targets replica identity full;

do $pub$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['timesheets', 'dashboard_widgets', 'sprints', 'goals', 'goal_targets'] loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception
        when duplicate_object then null;
        when others then
          if sqlerrm ilike '%already member%' then null; else raise; end if;
      end;
    end loop;
  end if;
end
$pub$;
