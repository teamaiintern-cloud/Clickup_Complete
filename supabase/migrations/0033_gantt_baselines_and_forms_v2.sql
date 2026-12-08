-- 0033_gantt_baselines_and_forms_v2.sql
-- Phase 3 schema & RLS:
--   1. gantt_baselines (named snapshot sets with container-privacy RLS)
--   2. task_dependencies upgrade: dependency_type (FS, SS, FF, SF) + lag_days
--   3. forms v2 upgrade: description, branding, conditional rules, strict workspace/list validation,
--      read_public_form_v2 RPC, and submit_public_form overload with custom_field_values mapping
--   4. Realtime publication + REPLICA IDENTITY FULL
--   No USING (true) / WITH CHECK (true).

-- ---------------------------------------------------------------
-- 1. Gantt Baselines (named snapshot sets)
-- ---------------------------------------------------------------
create table if not exists public.gantt_baselines (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  list_id uuid references public.lists(id) on delete cascade,
  name text not null,
  snapshots jsonb not null default '[]'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint gantt_baselines_name_length check (char_length(btrim(name)) between 1 and 120),
  constraint gantt_baselines_snapshots_array check (jsonb_typeof(snapshots) = 'array')
);

create index if not exists gantt_baselines_workspace_list_idx
  on public.gantt_baselines (workspace_id, list_id, created_at desc);

drop trigger if exists gantt_baselines_set_updated_at on public.gantt_baselines;
create trigger gantt_baselines_set_updated_at
  before update on public.gantt_baselines
  for each row execute function public.set_updated_at();

create or replace function public.prepare_gantt_baseline()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_list_ws uuid;
begin
  if new.created_by is null and auth.uid() is not null then
    new.created_by := auth.uid();
  end if;

  if new.list_id is not null then
    select s.workspace_id into v_list_ws
    from public.lists l
    join public.spaces s on s.id = l.space_id
    where l.id = new.list_id;

    if v_list_ws is null or v_list_ws is distinct from new.workspace_id then
      raise exception 'Baseline list belongs to a different workspace';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.prepare_gantt_baseline() from public, anon, authenticated;

drop trigger if exists gantt_baselines_prepare on public.gantt_baselines;
create trigger gantt_baselines_prepare
  before insert or update on public.gantt_baselines
  for each row execute function public.prepare_gantt_baseline();

alter table public.gantt_baselines enable row level security;

drop policy if exists gantt_baselines_select on public.gantt_baselines;
create policy gantt_baselines_select on public.gantt_baselines
  for select to authenticated
  using (
    public.is_workspace_member(workspace_id)
    and (list_id is null or public.can_access_list(list_id))
  );

drop policy if exists gantt_baselines_insert on public.gantt_baselines;
create policy gantt_baselines_insert on public.gantt_baselines
  for insert to authenticated
  with check (
    public.can_write_workspace(workspace_id)
    and (list_id is null or public.can_access_list(list_id))
    and (created_by is null or created_by = auth.uid())
  );

drop policy if exists gantt_baselines_update on public.gantt_baselines;
create policy gantt_baselines_update on public.gantt_baselines
  for update to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and (list_id is null or public.can_access_list(list_id))
  )
  with check (
    public.can_write_workspace(workspace_id)
    and (list_id is null or public.can_access_list(list_id))
  );

drop policy if exists gantt_baselines_delete on public.gantt_baselines;
create policy gantt_baselines_delete on public.gantt_baselines
  for delete to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and (list_id is null or public.can_access_list(list_id))
  );

revoke all on table public.gantt_baselines from anon, authenticated;
grant select, insert, update, delete on table public.gantt_baselines to authenticated;

-- ---------------------------------------------------------------
-- 2. Expand task_dependencies with dependency_type (FS/SS/FF/SF) + lag_days
-- ---------------------------------------------------------------
alter table public.task_dependencies
  add column if not exists dependency_type text not null default 'FS',
  add column if not exists lag_days integer not null default 0;

alter table public.task_dependencies drop constraint if exists task_dependencies_type_check;
alter table public.task_dependencies
  add constraint task_dependencies_type_check
  check (dependency_type in ('FS', 'SS', 'FF', 'SF'));

alter table public.task_dependencies drop constraint if exists task_dependencies_lag_check;
alter table public.task_dependencies
  add constraint task_dependencies_lag_check
  check (lag_days between -365 and 365);

drop policy if exists task_dependencies_update on public.task_dependencies;
create policy task_dependencies_update on public.task_dependencies
  for update to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and public.can_view_task(source_task_id)
    and (target_task_id is null or public.can_view_task(target_task_id))
  )
  with check (
    public.can_write_workspace(workspace_id)
    and public.can_view_task(source_task_id)
    and (target_task_id is null or public.can_view_task(target_task_id))
  );

grant update on table public.task_dependencies to authenticated;

-- ---------------------------------------------------------------
-- 3. Forms v2 (multi-field definitions, conditional rules, branding, custom-field mapping)
-- ---------------------------------------------------------------
alter table public.forms
  add column if not exists description text not null default '',
  add column if not exists branding jsonb not null default '{}'::jsonb,
  add column if not exists rules jsonb not null default '[]'::jsonb,
  add column if not exists default_priority text not null default '',
  add column if not exists updated_at timestamptz not null default now();

alter table public.forms drop constraint if exists forms_description_length;
alter table public.forms
  add constraint forms_description_length check (char_length(description) <= 2000);

alter table public.forms drop constraint if exists forms_branding_object;
alter table public.forms
  add constraint forms_branding_object check (jsonb_typeof(branding) = 'object');

alter table public.forms drop constraint if exists forms_rules_array;
alter table public.forms
  add constraint forms_rules_array check (jsonb_typeof(rules) = 'array');

alter table public.forms drop constraint if exists forms_default_priority_check;
alter table public.forms
  add constraint forms_default_priority_check check (default_priority in ('', 'urgent', 'high', 'normal', 'low'));

drop trigger if exists forms_set_updated_at on public.forms;
create trigger forms_set_updated_at
  before update on public.forms
  for each row execute function public.set_updated_at();

create or replace function public.prepare_form_v2()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_list_ws uuid;
  v_is_personal boolean;
begin
  select s.workspace_id, coalesce(l.is_personal, false)
  into v_list_ws, v_is_personal
  from public.lists l
  join public.spaces s on s.id = l.space_id
  where l.id = new.list_id;

  if v_list_ws is null or v_list_ws is distinct from new.workspace_id then
    raise exception 'Form list does not belong to the form workspace';
  end if;

  if v_is_personal then
    raise exception 'Public forms cannot target a private Personal List';
  end if;

  return new;
end;
$$;

revoke all on function public.prepare_form_v2() from public, anon, authenticated;

drop trigger if exists forms_prepare_v2 on public.forms;
create trigger forms_prepare_v2
  before insert or update of workspace_id, list_id on public.forms
  for each row execute function public.prepare_form_v2();

create or replace function public.read_public_form_v2(p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_form public.forms%rowtype;
begin
  if p_token is null then
    return null;
  end if;

  select f.* into v_form
  from public.forms f
  join public.lists l on l.id = f.list_id
  join public.spaces s on s.id = l.space_id
  where f.public_token = p_token
    and f.published = true
    and s.workspace_id = f.workspace_id
    and l.deleted_at is null
    and coalesce(l.is_personal, false) = false;

  if v_form.id is null then
    return null;
  end if;

  return jsonb_build_object(
    'id', v_form.id,
    'title', v_form.title,
    'description', v_form.description,
    'fields', v_form.fields,
    'rules', v_form.rules,
    'branding', v_form.branding,
    'default_priority', v_form.default_priority
  );
end;
$$;

revoke all on function public.read_public_form_v2(uuid) from public;
grant execute on function public.read_public_form_v2(uuid) to anon, authenticated;

create or replace function public.submit_public_form(
  p_token uuid,
  p_title text,
  p_details text,
  p_priority text,
  p_custom_values jsonb,
  p_due_date timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_form public.forms%rowtype;
  v_list_ws uuid;
  v_is_personal boolean;
  v_task_id uuid;
  v_title text;
  v_priority text;
  v_entry record;
  v_field_id uuid;
  v_field_valid boolean;
begin
  if p_token is null then
    raise exception 'Form token is required';
  end if;

  select * into v_form
  from public.forms f
  where f.public_token = p_token
    and f.published = true;

  if v_form.id is null then
    raise exception 'Form is not available';
  end if;

  -- Strictly verify list_id belongs to workspace_id and is not a Personal List
  select s.workspace_id, coalesce(l.is_personal, false)
  into v_list_ws, v_is_personal
  from public.lists l
  join public.spaces s on s.id = l.space_id
  where l.id = v_form.list_id
    and l.deleted_at is null;

  if v_list_ws is null or v_list_ws is distinct from v_form.workspace_id or v_is_personal then
    raise exception 'Form destination list is invalid';
  end if;

  v_title := left(btrim(coalesce(p_title, '')), 500);
  if v_title = '' then
    v_title := 'Form submission';
  end if;

  v_priority := lower(btrim(coalesce(nullif(p_priority, ''), v_form.default_priority, '')));
  if v_priority not in ('', 'urgent', 'high', 'normal', 'low') then
    v_priority := '';
  end if;

  insert into public.tasks (list_id, creator_id, task_name, details, status, priority, due_date, position)
  values (
    v_form.list_id,
    v_form.created_by,
    v_title,
    left(coalesce(p_details, ''), 20000),
    'todo',
    v_priority,
    p_due_date,
    0
  )
  returning id into v_task_id;

  -- Persist mapped custom field values (strictly validated to belong to form's workspace)
  if p_custom_values is not null and jsonb_typeof(p_custom_values) = 'object' then
    for v_entry in select key, value from jsonb_each(p_custom_values) loop
      if v_entry.key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
        v_field_id := v_entry.key::uuid;
        select exists (
          select 1
          from public.custom_field_definitions cfd
          where cfd.id = v_field_id
            and cfd.workspace_id = v_form.workspace_id
            and (cfd.list_id is null or cfd.list_id = v_form.list_id)
        ) into v_field_valid;

        if v_field_valid then
          insert into public.custom_field_values (field_id, task_id, value, updated_by)
          values (v_field_id, v_task_id, v_entry.value, v_form.created_by)
          on conflict (field_id, task_id)
          do update set value = excluded.value, updated_at = now();
        end if;
      end if;
    end loop;
  end if;

  return v_task_id;
end;
$$;

revoke all on function public.submit_public_form(uuid, text, text, text, jsonb, timestamptz) from public;
grant execute on function public.submit_public_form(uuid, text, text, text, jsonb, timestamptz) to anon, authenticated;

-- ---------------------------------------------------------------
-- 4. Realtime publication & REPLICA IDENTITY FULL
-- ---------------------------------------------------------------
do $rt$
declare
  v_table text;
  v_tables text[] := array['gantt_baselines', 'task_dependencies', 'forms'];
begin
  foreach v_table in array v_tables loop
    if to_regclass('public.' || v_table) is not null then
      execute format('alter table public.%I replica identity full', v_table);
      if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        begin
          execute format('alter publication supabase_realtime add table public.%I', v_table);
        exception
          when duplicate_object then null;
          when others then
            if sqlerrm ilike '%already member%' then null; else raise; end if;
        end;
      end if;
    end if;
  end loop;
end
$rt$;
