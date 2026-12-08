-- 0040_whiteboards_dashboards_more_parity.sql
-- Phase 5.5: ClickUp 4.0 Parity for Whiteboards (expanded shapes, frames, rotation, lock,
-- comment pins, public share token RPC, hub metadata), Dashboards (nested AND/OR filters,
-- saved filter templates, auto-refresh, public share, schedule config, Guest read-only guard),
-- and More/Customize navigation persistence.
-- Additive & idempotent. Zero USING (true) / WITH CHECK (true).

-- ---------------------------------------------------------------
-- 1. Whiteboards Parity
-- ---------------------------------------------------------------
alter table public.whiteboards
  add column if not exists space_id uuid references public.spaces(id) on delete set null,
  add column if not exists folder_id uuid references public.folders(id) on delete set null,
  add column if not exists list_id uuid references public.lists(id) on delete set null,
  add column if not exists is_favorite boolean not null default false,
  add column if not exists last_viewed_at timestamptz not null default now(),
  add column if not exists public_share_token uuid unique,
  add column if not exists public_share_enabled boolean not null default false,
  add column if not exists preferences jsonb not null default '{"gridSnap":true,"dotGrid":true,"edgeScroll":true,"lockShape":false,"reduceMotion":false}'::jsonb;

alter table public.whiteboard_items
  add column if not exists rotation double precision not null default 0,
  add column if not exists locked boolean not null default false;

alter table public.whiteboard_items drop constraint if exists whiteboard_items_kind_check;
alter table public.whiteboard_items
  add constraint whiteboard_items_kind_check check (
    kind in (
      'rect', 'rounded_rect', 'ellipse', 'diamond', 'triangle',
      'pill', 'star', 'parallelogram', 'cylinder', 'callout',
      'sticky', 'freehand', 'highlighter', 'text', 'frame',
      'image', 'connector', 'embed', 'comment_pin', 'mindmap'
    )
  );

create table if not exists public.whiteboard_comments (
  id uuid primary key default gen_random_uuid(),
  whiteboard_id uuid not null references public.whiteboards(id) on delete cascade,
  item_id uuid references public.whiteboard_items(id) on delete cascade,
  parent_id uuid references public.whiteboard_comments(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null,
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint whiteboard_comments_body_len check (char_length(btrim(body)) between 1 and 4000)
);

create index if not exists whiteboard_comments_board_idx
  on public.whiteboard_comments (whiteboard_id, created_at asc);

alter table public.whiteboard_comments enable row level security;

drop policy if exists whiteboard_comments_select on public.whiteboard_comments;
create policy whiteboard_comments_select on public.whiteboard_comments
  for select to authenticated
  using (public.whiteboard_access_level(whiteboard_id) is not null);

drop policy if exists whiteboard_comments_insert on public.whiteboard_comments;
create policy whiteboard_comments_insert on public.whiteboard_comments
  for insert to authenticated
  with check (
    author_id = auth.uid()
    and public.whiteboard_access_level(whiteboard_id) in ('comment', 'edit')
  );

drop policy if exists whiteboard_comments_update on public.whiteboard_comments;
create policy whiteboard_comments_update on public.whiteboard_comments
  for update to authenticated
  using (
    author_id = auth.uid()
    or public.whiteboard_access_level(whiteboard_id) = 'edit'
  )
  with check (
    author_id = auth.uid()
    or public.whiteboard_access_level(whiteboard_id) = 'edit'
  );

drop policy if exists whiteboard_comments_delete on public.whiteboard_comments;
create policy whiteboard_comments_delete on public.whiteboard_comments
  for delete to authenticated
  using (
    author_id = auth.uid()
    or public.whiteboard_access_level(whiteboard_id) = 'edit'
  );

revoke all on table public.whiteboard_comments from anon, authenticated;
grant select, insert, update, delete on table public.whiteboard_comments to authenticated;

create or replace function public.toggle_whiteboard_public_share(
  p_whiteboard_id uuid,
  p_enabled boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if public.whiteboard_access_level(p_whiteboard_id) <> 'edit' then
    raise exception 'Edit access required to manage public sharing';
  end if;

  update public.whiteboards
    set public_share_enabled = coalesce(p_enabled, false),
        public_share_token = coalesce(public_share_token, gen_random_uuid())
    where id = p_whiteboard_id
    returning public_share_token into v_token;

  return jsonb_build_object(
    'public_share_token', v_token,
    'public_share_enabled', coalesce(p_enabled, false)
  );
end;
$$;

revoke all on function public.toggle_whiteboard_public_share(uuid, boolean) from public, anon;
grant execute on function public.toggle_whiteboard_public_share(uuid, boolean) to authenticated;

create or replace function public.read_shared_whiteboard(p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_board public.whiteboards%rowtype;
  v_items jsonb;
begin
  if p_token is null then
    return null;
  end if;

  select * into v_board
  from public.whiteboards w
  where w.public_share_token = p_token
    and w.public_share_enabled = true
  limit 1;

  if v_board.id is null then
    return null;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', i.id,
        'whiteboardId', i.whiteboard_id,
        'kind', i.kind,
        'x', i.x,
        'y', i.y,
        'width', i.width,
        'height', i.height,
        'zIndex', i.z_index,
        'groupId', i.group_id,
        'textContent', i.text_content,
        'color', i.color,
        'points', i.points,
        'fromItemId', i.from_item_id,
        'toItemId', i.to_item_id,
        'imageUrl', i.image_url,
        'frameOrder', i.frame_order,
        'rotation', i.rotation,
        'locked', i.locked,
        'meta', i.meta
      )
      order by i.z_index asc, i.created_at asc
    ),
    '[]'::jsonb
  )
  into v_items
  from public.whiteboard_items i
  where i.whiteboard_id = v_board.id;

  return jsonb_build_object(
    'id', v_board.id,
    'title', v_board.title,
    'viewport', v_board.viewport,
    'updatedAt', v_board.updated_at,
    'items', v_items
  );
end;
$$;

revoke all on function public.read_shared_whiteboard(uuid) from public;
grant execute on function public.read_shared_whiteboard(uuid) to anon, authenticated;

-- ---------------------------------------------------------------
-- 2. Dashboards Parity
-- ---------------------------------------------------------------
alter table public.dashboards
  add column if not exists space_id uuid references public.spaces(id) on delete set null,
  add column if not exists folder_id uuid references public.folders(id) on delete set null,
  add column if not exists list_id uuid references public.lists(id) on delete set null,
  add column if not exists is_favorite boolean not null default false,
  add column if not exists last_viewed_at timestamptz not null default now(),
  add column if not exists auto_refresh_minutes integer not null default 0,
  add column if not exists filters jsonb not null default '{"combinator":"AND","groups":[]}'::jsonb,
  add column if not exists public_share_token uuid unique,
  add column if not exists public_share_enabled boolean not null default false,
  add column if not exists email_schedule jsonb not null default '{}'::jsonb;

alter table public.dashboards drop constraint if exists dashboards_auto_refresh_check;
alter table public.dashboards
  add constraint dashboards_auto_refresh_check
  check (auto_refresh_minutes in (0, 5, 15, 30, 60));

-- Enforce Guest read-only even on DELETE
drop policy if exists dashboards_delete on public.dashboards;
create policy dashboards_delete on public.dashboards
  for delete to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and (created_by = auth.uid() or public.is_workspace_admin(workspace_id))
  );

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
      'markdown', 'embed', 'ai_summary',
      'portfolio', 'ai_standup', 'ai_project_update', 'ai_team_standup',
      'timesheet_card', 'time_est_vs_tracked', 'status_over_time',
      'time_in_status', 'priority_over_time'
    )
  );

create table if not exists public.dashboard_filter_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  name text not null,
  filters jsonb not null default '{"combinator":"AND","groups":[]}'::jsonb,
  created_at timestamptz not null default now(),
  constraint dashboard_filter_templates_name_len check (char_length(btrim(name)) between 1 and 120)
);

create index if not exists dashboard_filter_templates_ws_idx
  on public.dashboard_filter_templates (workspace_id, created_at desc);

alter table public.dashboard_filter_templates enable row level security;

drop policy if exists dashboard_filter_templates_select on public.dashboard_filter_templates;
create policy dashboard_filter_templates_select on public.dashboard_filter_templates
  for select to authenticated
  using (workspace_id in (select public.current_workspace_ids()));

drop policy if exists dashboard_filter_templates_insert on public.dashboard_filter_templates;
create policy dashboard_filter_templates_insert on public.dashboard_filter_templates
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );

drop policy if exists dashboard_filter_templates_delete on public.dashboard_filter_templates;
create policy dashboard_filter_templates_delete on public.dashboard_filter_templates
  for delete to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and (created_by = auth.uid() or public.is_workspace_admin(workspace_id))
  );

revoke all on table public.dashboard_filter_templates from anon, authenticated;
grant select, insert, delete on table public.dashboard_filter_templates to authenticated;

create or replace function public.toggle_dashboard_public_share(
  p_dashboard_id uuid,
  p_enabled boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if not public.dashboard_can_write(p_dashboard_id) then
    raise exception 'Write access required to manage dashboard public sharing';
  end if;

  update public.dashboards
    set public_share_enabled = coalesce(p_enabled, false),
        public_share_token = coalesce(public_share_token, gen_random_uuid())
    where id = p_dashboard_id
    returning public_share_token into v_token;

  return jsonb_build_object(
    'public_share_token', v_token,
    'public_share_enabled', coalesce(p_enabled, false)
  );
end;
$$;

revoke all on function public.toggle_dashboard_public_share(uuid, boolean) from public, anon;
grant execute on function public.toggle_dashboard_public_share(uuid, boolean) to authenticated;

create or replace function public.read_shared_dashboard(p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_dash public.dashboards%rowtype;
  v_widgets jsonb;
begin
  if p_token is null then
    return null;
  end if;

  select * into v_dash
  from public.dashboards d
  where d.public_share_token = p_token
    and d.public_share_enabled = true
  limit 1;

  if v_dash.id is null then
    return null;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', w.id,
        'kind', w.kind,
        'title', w.title,
        'layout', w.layout,
        'config', w.config
      )
      order by w.position asc
    ),
    '[]'::jsonb
  )
  into v_widgets
  from public.dashboard_widgets w
  where w.dashboard_id = v_dash.id;

  return jsonb_build_object(
    'id', v_dash.id,
    'title', v_dash.title,
    'updatedAt', v_dash.updated_at,
    'widgets', v_widgets
  );
end;
$$;

revoke all on function public.read_shared_dashboard(uuid) from public;
grant execute on function public.read_shared_dashboard(uuid) to anon, authenticated;

-- ---------------------------------------------------------------
-- 3. Realtime publication + REPLICA IDENTITY FULL
-- ---------------------------------------------------------------
alter table public.whiteboard_comments replica identity full;
alter table public.dashboard_filter_templates replica identity full;

do $pub$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['whiteboard_comments', 'dashboard_filter_templates'] loop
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
