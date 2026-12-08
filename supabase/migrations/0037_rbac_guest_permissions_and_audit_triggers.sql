-- 0037_rbac_guest_permissions_and_audit_triggers.sql
-- Phase 5: Granular Custom Role permission matrix + has_permission(),
-- item-level guest_permissions (view/comment/edit/full), automated Admin-only audit_logs triggers,
-- user preferences persistence, and SHA-256 token-authenticated MCP RPCs.
-- Additive & idempotent. Zero USING (true) / WITH CHECK (true).

-- ---------------------------------------------------------------
-- 1. Granular Custom Role Permission Matrix
-- ---------------------------------------------------------------
alter table public.custom_roles
  add column if not exists description text not null default '',
  add column if not exists permissions jsonb not null default '{
    "manage_workspace": false,
    "manage_members": false,
    "manage_roles": false,
    "create_tasks": true,
    "delete_tasks": false,
    "approve_timesheets": false,
    "manage_automations": false,
    "view_audit_log": false,
    "export_data": true
  }'::jsonb;

drop policy if exists custom_roles_update on public.custom_roles;
create policy custom_roles_update on public.custom_roles
  for update to authenticated
  using (public.is_workspace_admin(workspace_id))
  with check (public.is_workspace_admin(workspace_id));

grant update on table public.custom_roles to authenticated;

create or replace function public.has_permission(
  p_workspace_id uuid,
  p_perm_key text
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_custom_role_id uuid;
  v_perms jsonb;
begin
  if auth.uid() is null or p_workspace_id is null or nullif(btrim(p_perm_key), '') is null then
    return false;
  end if;

  select wm.role, wm.custom_role_id into v_role, v_custom_role_id
  from public.workspace_members wm
  where wm.workspace_id = p_workspace_id and wm.user_id = auth.uid()
  limit 1;

  if v_role is null then
    return false;
  end if;

  if upper(v_role) in ('OWNER', 'ADMIN') then
    return true;
  end if;

  if v_custom_role_id is not null then
    select cr.permissions into v_perms
    from public.custom_roles cr
    where cr.id = v_custom_role_id and cr.workspace_id = p_workspace_id;
    if v_perms is not null and v_perms ? p_perm_key then
      return coalesce((v_perms ->> p_perm_key)::boolean, false);
    end if;
  end if;

  if upper(v_role) = 'MEMBER' then
    return p_perm_key in ('create_tasks', 'export_data');
  end if;

  return false;
end;
$$;

revoke all on function public.has_permission(uuid, text) from public, anon;
grant execute on function public.has_permission(uuid, text) to authenticated;

-- ---------------------------------------------------------------
-- 2. Item-Level Guest Permissions (view / comment / edit / full)
-- ---------------------------------------------------------------
create table if not exists public.guest_permissions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_type text not null,
  entity_id uuid not null,
  permission_level text not null default 'view',
  granted_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint guest_permissions_entity_check check (entity_type in ('space', 'folder', 'list', 'task', 'doc')),
  constraint guest_permissions_level_check check (permission_level in ('view', 'comment', 'edit', 'full')),
  constraint guest_permissions_unique unique (workspace_id, user_id, entity_type, entity_id)
);

create index if not exists guest_permissions_ws_user_idx
  on public.guest_permissions (workspace_id, user_id);

drop trigger if exists guest_permissions_set_updated_at on public.guest_permissions;
create trigger guest_permissions_set_updated_at
  before update on public.guest_permissions
  for each row execute function public.set_updated_at();

alter table public.guest_permissions enable row level security;

drop policy if exists guest_permissions_select on public.guest_permissions;
create policy guest_permissions_select on public.guest_permissions
  for select to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (user_id = auth.uid() or public.is_workspace_admin(workspace_id))
  );

drop policy if exists guest_permissions_insert on public.guest_permissions;
create policy guest_permissions_insert on public.guest_permissions
  for insert to authenticated
  with check (
    granted_by = auth.uid()
    and public.is_workspace_admin(workspace_id)
  );

drop policy if exists guest_permissions_update on public.guest_permissions;
create policy guest_permissions_update on public.guest_permissions
  for update to authenticated
  using (public.is_workspace_admin(workspace_id))
  with check (public.is_workspace_admin(workspace_id));

drop policy if exists guest_permissions_delete on public.guest_permissions;
create policy guest_permissions_delete on public.guest_permissions
  for delete to authenticated
  using (public.is_workspace_admin(workspace_id));

revoke all on table public.guest_permissions from anon, authenticated;
grant select, insert, update, delete on table public.guest_permissions to authenticated;

create or replace function public.guest_has_entity_permission(
  p_workspace_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_min_level text default 'view'
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_level text;
  v_rank integer;
  v_min_rank integer;
begin
  if auth.uid() is null then
    return false;
  end if;
  if public.is_workspace_admin(p_workspace_id) then
    return true;
  end if;

  select gp.permission_level into v_level
  from public.guest_permissions gp
  where gp.workspace_id = p_workspace_id
    and gp.user_id = auth.uid()
    and gp.entity_type = p_entity_type
    and gp.entity_id = p_entity_id
  limit 1;

  if v_level is null then
    return false;
  end if;

  v_rank := case v_level when 'full' then 4 when 'edit' then 3 when 'comment' then 2 else 1 end;
  v_min_rank := case p_min_level when 'full' then 4 when 'edit' then 3 when 'comment' then 2 else 1 end;
  return v_rank >= v_min_rank;
end;
$$;

revoke all on function public.guest_has_entity_permission(uuid, text, uuid, text) from public, anon;
grant execute on function public.guest_has_entity_permission(uuid, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------
-- 3. Strict Admin-only Audit Logs & Automated Triggers
-- ---------------------------------------------------------------
alter table public.audit_logs
  add column if not exists metadata jsonb not null default '{}'::jsonb;

drop policy if exists audit_logs_select on public.audit_logs;
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (
    public.is_workspace_admin(workspace_id)
    or public.has_permission(workspace_id, 'view_audit_log')
  );

create or replace function public.record_security_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_action text;
  v_detail text;
  v_meta jsonb := '{}'::jsonb;
begin
  if tg_table_name = 'workspace_members' then
    v_ws := coalesce(new.workspace_id, old.workspace_id);
    if tg_op = 'INSERT' then
      v_action := 'member.added';
      v_detail := 'Role: ' || coalesce(new.role, 'MEMBER');
      v_meta := jsonb_build_object('user_id', new.user_id, 'role', new.role);
    elsif tg_op = 'UPDATE' then
      if new.role is not distinct from old.role and new.custom_role_id is not distinct from old.custom_role_id then
        return new;
      end if;
      v_action := 'member.role_updated';
      v_detail := coalesce(old.role, '') || ' -> ' || coalesce(new.role, '');
      v_meta := jsonb_build_object('user_id', new.user_id, 'old_role', old.role, 'new_role', new.role, 'custom_role_id', new.custom_role_id);
    elsif tg_op = 'DELETE' then
      v_action := 'member.removed';
      v_detail := 'Removed member (' || coalesce(old.role, '') || ')';
      v_meta := jsonb_build_object('user_id', old.user_id, 'role', old.role);
    end if;

  elsif tg_table_name = 'custom_roles' then
    v_ws := coalesce(new.workspace_id, old.workspace_id);
    v_action := 'role.' || lower(tg_op);
    v_detail := 'Custom role: ' || coalesce(new.name, old.name, '');
    v_meta := jsonb_build_object('role_id', coalesce(new.id, old.id));

  elsif tg_table_name = 'guest_permissions' then
    v_ws := coalesce(new.workspace_id, old.workspace_id);
    v_action := 'guest_permission.' || lower(tg_op);
    v_detail := coalesce(new.entity_type, old.entity_type) || ' (' || coalesce(new.permission_level, old.permission_level) || ')';
    v_meta := jsonb_build_object('user_id', coalesce(new.user_id, old.user_id), 'entity_id', coalesce(new.entity_id, old.entity_id));

  elsif tg_table_name = 'timesheets' then
    v_ws := new.workspace_id;
    if new.status is not distinct from old.status then
      return new;
    end if;
    v_action := 'timesheet.' || new.status;
    v_detail := 'Week ' || new.week_start::text || ' -> ' || new.status;
    v_meta := jsonb_build_object('timesheet_id', new.id, 'user_id', new.user_id, 'status', new.status);

  elsif tg_table_name = 'automations' then
    v_ws := coalesce(new.workspace_id, old.workspace_id);
    v_action := 'automation.' || lower(tg_op);
    v_detail := coalesce(new.name, old.name, '');
    v_meta := jsonb_build_object('automation_id', coalesce(new.id, old.id));
  end if;

  if v_ws is not null and exists (select 1 from public.workspaces w where w.id = v_ws) then
    insert into public.audit_logs (workspace_id, actor_id, action, detail, metadata)
    values (v_ws, auth.uid(), left(v_action, 80), left(coalesce(v_detail, ''), 500), v_meta);
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists audit_workspace_members on public.workspace_members;
create trigger audit_workspace_members
  after insert or update or delete on public.workspace_members
  for each row execute function public.record_security_audit();

drop trigger if exists audit_custom_roles on public.custom_roles;
create trigger audit_custom_roles
  after insert or update or delete on public.custom_roles
  for each row execute function public.record_security_audit();

drop trigger if exists audit_guest_permissions on public.guest_permissions;
create trigger audit_guest_permissions
  after insert or update or delete on public.guest_permissions
  for each row execute function public.record_security_audit();

drop trigger if exists audit_timesheets on public.timesheets;
create trigger audit_timesheets
  after update of status on public.timesheets
  for each row execute function public.record_security_audit();

drop trigger if exists audit_automations on public.automations;
create trigger audit_automations
  after insert or delete on public.automations
  for each row execute function public.record_security_audit();

-- ---------------------------------------------------------------
-- 4. User Preferences persistence column
-- ---------------------------------------------------------------
alter table public.user_workspace_settings
  add column if not exists preferences jsonb not null default '{}'::jsonb;

-- ---------------------------------------------------------------
-- 5. Token-authenticated Local MCP Server RPCs (SHA-256 verified)
-- ---------------------------------------------------------------
create or replace function public.mcp_execute_tool(
  p_token text,
  p_tool text,
  p_args jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_schema text;
  v_hash text;
  v_user uuid;
  v_ws uuid;
  v_role text;
  v_list_id uuid;
  v_task_id uuid;
  v_result jsonb;
  v_query text;
begin
  if p_token is null or char_length(p_token) < 20 then
    raise exception 'Invalid personal API token' using errcode = '28000';
  end if;

  select n.nspname into v_schema
  from pg_extension e
  join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pgcrypto'
  limit 1;

  if v_schema is null then
    raise exception 'pgcrypto extension required';
  end if;

  execute format(
    'select encode(%I.digest(convert_to($1, ''utf8''), ''sha256''), ''hex'')',
    v_schema
  ) into v_hash using p_token;

  select t.user_id, t.workspace_id into v_user, v_ws
  from public.api_tokens t
  where t.token_hash = v_hash and t.revoked_at is null
  limit 1;

  if v_user is null or v_ws is null then
    raise exception 'Invalid or revoked personal API token' using errcode = '28000';
  end if;

  select wm.role into v_role
  from public.workspace_members wm
  where wm.workspace_id = v_ws and wm.user_id = v_user
  limit 1;

  if v_role is null then
    raise exception 'Token user is not an active workspace member' using errcode = '28000';
  end if;

  if p_tool = 'list_tasks' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', tk.id,
      'task_name', tk.task_name,
      'status', tk.status,
      'priority', tk.priority,
      'list_id', tk.list_id,
      'due_date', tk.due_date
    ) order by tk.created_at desc), '[]'::jsonb)
    into v_result
    from public.tasks tk
    join public.lists l on l.id = tk.list_id
    join public.spaces s on s.id = l.space_id
    where s.workspace_id = v_ws
      and tk.deleted_at is null
      and (
        tk.is_private = false
        or tk.creator_id = v_user
        or exists (select 1 from public.task_assignees ta where ta.task_id = tk.id and ta.user_id = v_user)
      )
      and (nullif(p_args->>'status', '') is null or tk.status = p_args->>'status')
    limit 50;
    return jsonb_build_object('tasks', v_result);

  elsif p_tool = 'create_task' then
    if upper(v_role) = 'GUEST' then
      raise exception 'Guests cannot create tasks via MCP';
    end if;
    if coalesce(p_args->>'list_id', '') ~ '^[0-9a-fA-F-]{36}$' then
      select l.id into v_list_id
      from public.lists l
      join public.spaces s on s.id = l.space_id
      where l.id = (p_args->>'list_id')::uuid and s.workspace_id = v_ws;
    else
      select l.id into v_list_id
      from public.lists l
      join public.spaces s on s.id = l.space_id
      where s.workspace_id = v_ws
      order by l.created_at asc
      limit 1;
    end if;
    if v_list_id is null then
      raise exception 'Valid workspace list_id is required';
    end if;
    insert into public.tasks (list_id, creator_id, task_name, details, status, priority)
    values (
      v_list_id,
      v_user,
      left(coalesce(nullif(btrim(p_args->>'task_name'), ''), 'MCP Task'), 500),
      left(coalesce(p_args->>'details', ''), 20000),
      coalesce(nullif(p_args->>'status', ''), 'todo'),
      coalesce(p_args->>'priority', 'normal')
    )
    returning id into v_task_id;
    return jsonb_build_object('id', v_task_id, 'list_id', v_list_id, 'created', true);

  elsif p_tool = 'update_task' then
    if upper(v_role) = 'GUEST' then
      raise exception 'Guests cannot update tasks via MCP';
    end if;
    if not (coalesce(p_args->>'task_id', '') ~ '^[0-9a-fA-F-]{36}$') then
      raise exception 'Valid task_id is required';
    end if;
    v_task_id := (p_args->>'task_id')::uuid;
    if public.task_workspace_id(v_task_id) <> v_ws then
      raise exception 'Task not found in token workspace';
    end if;
    update public.tasks
      set task_name = coalesce(nullif(btrim(p_args->>'task_name'), ''), task_name),
          status = coalesce(nullif(btrim(p_args->>'status'), ''), status),
          priority = case when p_args ? 'priority' then coalesce(p_args->>'priority', priority) else priority end,
          details = case when p_args ? 'details' then coalesce(p_args->>'details', details) else details end
      where id = v_task_id and deleted_at is null;
    return jsonb_build_object('id', v_task_id, 'updated', true);

  elsif p_tool = 'search_workspace' then
    v_query := '%' || coalesce(btrim(p_args->>'query'), '') || '%';
    select coalesce(jsonb_agg(jsonb_build_object(
      'type', 'task', 'id', tk.id, 'title', tk.task_name, 'status', tk.status
    )), '[]'::jsonb)
    into v_result
    from public.tasks tk
    join public.lists l on l.id = tk.list_id
    join public.spaces s on s.id = l.space_id
    where s.workspace_id = v_ws
      and tk.deleted_at is null
      and tk.task_name ilike v_query
      and (tk.is_private = false or tk.creator_id = v_user)
    limit 25;
    return jsonb_build_object('results', v_result);

  elsif p_tool = 'list_docs' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', d.id, 'title', d.title, 'is_wiki', d.is_wiki, 'updated_at', d.updated_at
    ) order by d.updated_at desc), '[]'::jsonb)
    into v_result
    from public.docs d
    where d.workspace_id = v_ws
      and d.archived_at is null
      and (d.is_private = false or d.created_by = v_user)
    limit 50;
    return jsonb_build_object('docs', v_result);

  else
    raise exception 'Unknown MCP tool: %', p_tool;
  end if;
end;
$$;

revoke all on function public.mcp_execute_tool(text, text, jsonb) from public;
grant execute on function public.mcp_execute_tool(text, text, jsonb) to anon, authenticated;
