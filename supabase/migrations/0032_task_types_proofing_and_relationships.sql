-- 0032_task_types_proofing_and_relationships.sql
-- Phase 2 schema & RLS:
--   1. custom_task_types (workspace-scoped, seeded with Task/Milestone/Bug/Feature/Epic/Lead)
--      + tasks.task_type_id + custom_field_definitions.task_type_ids
--   2. task_relationships (many-to-many typed links across tasks/lists/docs/URLs)
--      with active-member + container-privacy RLS
--   3. proofing_annotations upgrade (resolved_at, resolved_by, assignee_id,
--      parent_annotation_id, version_id, video_timestamp_ms, status, UPDATE RLS)
--   4. Strict Personal List owner-only isolation (lists.is_personal + ensure_personal_list RPC)
--   5. Realtime publication + REPLICA IDENTITY FULL for all Phase 2 tables
--   No USING (true) / WITH CHECK (true).

-- ---------------------------------------------------------------
-- 1. Custom Task Types
-- ---------------------------------------------------------------
create table if not exists public.custom_task_types (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  slug text not null,
  name text not null,
  plural_name text not null default '',
  description text not null default '',
  icon text not null default 'check-square',
  color text not null default '#7B68EE',
  is_default boolean not null default false,
  is_system boolean not null default false,
  position integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint custom_task_types_slug_check check (slug ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
  constraint custom_task_types_name_length check (char_length(btrim(name)) between 1 and 60),
  constraint custom_task_types_plural_length check (char_length(plural_name) <= 60),
  constraint custom_task_types_desc_length check (char_length(description) <= 300),
  constraint custom_task_types_icon_length check (char_length(icon) between 1 and 40),
  constraint custom_task_types_color_check check (color ~ '^#[0-9a-fA-F]{6}$'),
  constraint custom_task_types_workspace_slug_unique unique (workspace_id, slug)
);

create index if not exists custom_task_types_workspace_pos_idx
  on public.custom_task_types (workspace_id, position);

drop trigger if exists custom_task_types_set_updated_at on public.custom_task_types;
create trigger custom_task_types_set_updated_at
  before update on public.custom_task_types
  for each row execute function public.set_updated_at();

create or replace function public.seed_default_custom_task_types(p_workspace_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_workspace_id is null then
    return;
  end if;

  insert into public.custom_task_types (
    workspace_id, slug, name, plural_name, description, icon, color, is_default, is_system, position
  )
  values
    (p_workspace_id, 'task',      'Task',      'Tasks',      'Standard actionable work item',            'check-square', '#7B68EE', true,  true,  0),
    (p_workspace_id, 'milestone', 'Milestone', 'Milestones', 'Key deliverable or schedule checkpoint',   'diamond',      '#F59E0B', false, true,  1),
    (p_workspace_id, 'bug',       'Bug',       'Bugs',       'Software defect or regression to resolve', 'bug',          '#EF4444', false, false, 2),
    (p_workspace_id, 'feature',   'Feature',   'Features',   'New product capability or enhancement',    'sparkles',     '#10B981', false, false, 3),
    (p_workspace_id, 'epic',      'Epic',      'Epics',      'Large cross-sprint initiative',            'layers',       '#8B5CF6', false, false, 4),
    (p_workspace_id, 'lead',      'Lead',      'Leads',      'Sales prospect or CRM contact item',       'user-check',   '#3B82F6', false, false, 5)
  on conflict (workspace_id, slug) do nothing;
end;
$$;

revoke all on function public.seed_default_custom_task_types(uuid) from public, anon, authenticated;

create or replace function public.workspaces_seed_custom_task_types()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_default_custom_task_types(new.id);
  return new;
end;
$$;

revoke all on function public.workspaces_seed_custom_task_types() from public, anon, authenticated;

drop trigger if exists workspaces_after_insert_seed_task_types on public.workspaces;
create trigger workspaces_after_insert_seed_task_types
  after insert on public.workspaces
  for each row execute function public.workspaces_seed_custom_task_types();

-- Backfill all existing workspaces
do $$
declare
  v_ws_id uuid;
begin
  for v_ws_id in select id from public.workspaces loop
    perform public.seed_default_custom_task_types(v_ws_id);
  end loop;
end $$;

alter table public.custom_task_types enable row level security;

drop policy if exists custom_task_types_select_member on public.custom_task_types;
create policy custom_task_types_select_member on public.custom_task_types
  for select to authenticated
  using (public.is_workspace_member(workspace_id));

drop policy if exists custom_task_types_insert_admin on public.custom_task_types;
create policy custom_task_types_insert_admin on public.custom_task_types
  for insert to authenticated
  with check (
    public.is_workspace_admin(workspace_id)
    and (created_by is null or created_by = auth.uid())
  );

drop policy if exists custom_task_types_update_admin on public.custom_task_types;
create policy custom_task_types_update_admin on public.custom_task_types
  for update to authenticated
  using (public.is_workspace_admin(workspace_id))
  with check (public.is_workspace_admin(workspace_id));

drop policy if exists custom_task_types_delete_admin on public.custom_task_types;
create policy custom_task_types_delete_admin on public.custom_task_types
  for delete to authenticated
  using (public.is_workspace_admin(workspace_id) and is_system = false);

revoke all on table public.custom_task_types from anon, authenticated;
grant select, insert, update, delete on table public.custom_task_types to authenticated;

-- Link tasks.task_type_id & relax tasks.task_type check for custom slugs
alter table public.tasks
  add column if not exists task_type_id uuid references public.custom_task_types(id) on delete set null;

create index if not exists tasks_task_type_id_idx on public.tasks (task_type_id);

alter table public.tasks drop constraint if exists tasks_task_type_check;
alter table public.tasks
  add constraint tasks_task_type_check
  check (task_type ~ '^[a-z0-9][a-z0-9_-]{0,39}$');

-- Backfill tasks.task_type_id for existing tasks
update public.tasks t
   set task_type_id = ctt.id
  from public.lists l
  join public.spaces s on s.id = l.space_id
  join public.custom_task_types ctt on ctt.workspace_id = s.workspace_id
 where t.list_id = l.id
   and ctt.slug = coalesce(nullif(t.task_type, ''), 'task')
   and t.task_type_id is null;

create or replace function public.sync_task_type_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_type_ws uuid;
  v_type_slug text;
  v_found_id uuid;
begin
  select s.workspace_id into v_ws
  from public.lists l
  join public.spaces s on s.id = l.space_id
  where l.id = new.list_id;

  if v_ws is null then
    return new;
  end if;

  if new.task_type_id is not null then
    select ctt.workspace_id, ctt.slug
    into v_type_ws, v_type_slug
    from public.custom_task_types ctt
    where ctt.id = new.task_type_id;

    if v_type_ws is null or v_type_ws is distinct from v_ws then
      raise exception 'Task type belongs to a different workspace';
    end if;

    new.task_type := v_type_slug;
  else
    select ctt.id into v_found_id
    from public.custom_task_types ctt
    where ctt.workspace_id = v_ws
      and ctt.slug = coalesce(nullif(new.task_type, ''), 'task')
    limit 1;

    if v_found_id is not null then
      new.task_type_id := v_found_id;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.sync_task_type_fields() from public, anon, authenticated;

drop trigger if exists tasks_sync_task_type_fields on public.tasks;
create trigger tasks_sync_task_type_fields
  before insert or update of list_id, task_type, task_type_id on public.tasks
  for each row execute function public.sync_task_type_fields();

-- Scope custom_field_definitions to multiple task types (empty = applies to all)
alter table public.custom_field_definitions
  add column if not exists task_type_ids uuid[] not null default '{}'::uuid[];

create index if not exists custom_field_definitions_task_type_ids_idx
  on public.custom_field_definitions using gin (task_type_ids);

-- ---------------------------------------------------------------
-- 2. Task Relationships (many-to-many typed links across tasks/lists/docs/URLs)
-- ---------------------------------------------------------------
create table if not exists public.task_relationships (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  source_task_id uuid not null references public.tasks(id) on delete cascade,
  target_type text not null check (target_type in ('task', 'list', 'doc', 'url')),
  target_task_id uuid references public.tasks(id) on delete cascade,
  target_list_id uuid references public.lists(id) on delete cascade,
  target_doc_id uuid references public.docs(id) on delete cascade,
  target_url text,
  target_title text not null default '',
  relation_type text not null default 'relates_to' check (relation_type in (
    'relates_to', 'duplicates', 'duplicated_by', 'parent_of', 'child_of',
    'linked_doc', 'linked_list', 'external_link'
  )),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint task_relationships_title_length check (char_length(target_title) <= 200),
  constraint task_relationships_url_length check (target_url is null or char_length(target_url) <= 2000),
  constraint task_relationships_target_shape check (
    (target_type = 'task' and target_task_id is not null and target_task_id <> source_task_id
      and target_list_id is null and target_doc_id is null and target_url is null)
    or
    (target_type = 'list' and target_list_id is not null
      and target_task_id is null and target_doc_id is null and target_url is null)
    or
    (target_type = 'doc' and target_doc_id is not null
      and target_task_id is null and target_list_id is null and target_url is null)
    or
    (target_type = 'url' and target_url is not null and target_url ~* '^https?://'
      and target_task_id is null and target_list_id is null and target_doc_id is null)
  )
);

create index if not exists task_relationships_source_idx
  on public.task_relationships (source_task_id, created_at);

create index if not exists task_relationships_target_task_idx
  on public.task_relationships (target_task_id)
  where target_task_id is not null;

create unique index if not exists task_relationships_unique_link_idx
  on public.task_relationships (
    source_task_id,
    target_type,
    coalesce(target_task_id::text, target_list_id::text, target_doc_id::text, target_url),
    relation_type
  );

drop trigger if exists task_relationships_set_updated_at on public.task_relationships;
create trigger task_relationships_set_updated_at
  before update on public.task_relationships
  for each row execute function public.set_updated_at();

create or replace function public.prepare_task_relationship()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_src_ws uuid;
  v_tgt_ws uuid;
begin
  v_src_ws := public.task_workspace_id(new.source_task_id);
  if v_src_ws is null then
    raise exception 'Source task not found';
  end if;
  if new.workspace_id is null then
    new.workspace_id := v_src_ws;
  elsif new.workspace_id is distinct from v_src_ws then
    raise exception 'Relationship workspace mismatch with source task';
  end if;

  if new.created_by is null and auth.uid() is not null then
    new.created_by := auth.uid();
  end if;

  if new.target_type = 'task' then
    v_tgt_ws := public.task_workspace_id(new.target_task_id);
    if v_tgt_ws is distinct from v_src_ws then
      raise exception 'Target task is outside the workspace';
    end if;
  elsif new.target_type = 'list' then
    select s.workspace_id into v_tgt_ws
    from public.lists l
    join public.spaces s on s.id = l.space_id
    where l.id = new.target_list_id;
    if v_tgt_ws is distinct from v_src_ws then
      raise exception 'Target list is outside the workspace';
    end if;
  elsif new.target_type = 'doc' then
    select d.workspace_id into v_tgt_ws
    from public.docs d
    where d.id = new.target_doc_id;
    if v_tgt_ws is distinct from v_src_ws then
      raise exception 'Target doc is outside the workspace';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.prepare_task_relationship() from public, anon, authenticated;

drop trigger if exists task_relationships_prepare on public.task_relationships;
create trigger task_relationships_prepare
  before insert or update on public.task_relationships
  for each row execute function public.prepare_task_relationship();

create or replace function public.can_view_relationship_target(
  p_target_type text,
  p_target_task_id uuid,
  p_target_list_id uuid,
  p_target_doc_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_target_type
    when 'task' then public.can_view_task(p_target_task_id)
    when 'list' then public.can_access_list(p_target_list_id)
    when 'doc'  then public.doc_access_level(p_target_doc_id) is not null
    when 'url'  then true
    else false
  end;
$$;

revoke all on function public.can_view_relationship_target(text, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.can_view_relationship_target(text, uuid, uuid, uuid) to authenticated;

alter table public.task_relationships enable row level security;

drop policy if exists task_relationships_select on public.task_relationships;
create policy task_relationships_select on public.task_relationships
  for select to authenticated
  using (
    public.is_workspace_member(workspace_id)
    and public.can_view_task(source_task_id)
    and public.can_view_relationship_target(target_type, target_task_id, target_list_id, target_doc_id)
  );

drop policy if exists task_relationships_insert on public.task_relationships;
create policy task_relationships_insert on public.task_relationships
  for insert to authenticated
  with check (
    public.can_write_workspace(workspace_id)
    and public.can_view_task(source_task_id)
    and public.can_view_relationship_target(target_type, target_task_id, target_list_id, target_doc_id)
  );

drop policy if exists task_relationships_update on public.task_relationships;
create policy task_relationships_update on public.task_relationships
  for update to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and public.can_view_task(source_task_id)
  )
  with check (
    public.can_write_workspace(workspace_id)
    and public.can_view_task(source_task_id)
    and public.can_view_relationship_target(target_type, target_task_id, target_list_id, target_doc_id)
  );

drop policy if exists task_relationships_delete on public.task_relationships;
create policy task_relationships_delete on public.task_relationships
  for delete to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and public.can_view_task(source_task_id)
  );

revoke all on table public.task_relationships from anon, authenticated;
grant select, insert, update, delete on table public.task_relationships to authenticated;

-- ---------------------------------------------------------------
-- 3. Upgrade proofing_annotations (resolve, assign, threads, versions, video timestamps, UPDATE RLS)
-- ---------------------------------------------------------------
alter table public.proofing_annotations
  add column if not exists resolved_at timestamptz,
  add column if not exists resolved_by uuid references auth.users(id) on delete set null,
  add column if not exists assignee_id uuid references auth.users(id) on delete set null,
  add column if not exists parent_annotation_id uuid references public.proofing_annotations(id) on delete cascade,
  add column if not exists version_id uuid references public.attachment_versions(id) on delete set null,
  add column if not exists video_timestamp_ms integer,
  add column if not exists status text not null default 'open',
  add column if not exists updated_at timestamptz not null default now();

alter table public.proofing_annotations drop constraint if exists proofing_annotations_video_ts_check;
alter table public.proofing_annotations
  add constraint proofing_annotations_video_ts_check
  check (video_timestamp_ms is null or video_timestamp_ms >= 0);

alter table public.proofing_annotations drop constraint if exists proofing_annotations_status_check;
alter table public.proofing_annotations
  add constraint proofing_annotations_status_check
  check (status in ('open', 'resolved'));

alter table public.proofing_annotations drop constraint if exists proofing_annotations_no_self_parent;
alter table public.proofing_annotations
  add constraint proofing_annotations_no_self_parent
  check (parent_annotation_id is null or parent_annotation_id <> id);

create index if not exists proofing_annotations_parent_idx
  on public.proofing_annotations (parent_annotation_id)
  where parent_annotation_id is not null;

create index if not exists proofing_annotations_assignee_idx
  on public.proofing_annotations (assignee_id)
  where assignee_id is not null;

drop trigger if exists proofing_annotations_set_updated_at on public.proofing_annotations;
create trigger proofing_annotations_set_updated_at
  before update on public.proofing_annotations
  for each row execute function public.set_updated_at();

create or replace function public.prepare_proofing_annotation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent_att uuid;
  v_ver_att uuid;
begin
  if new.parent_annotation_id is not null then
    select pa.attachment_id into v_parent_att
    from public.proofing_annotations pa
    where pa.id = new.parent_annotation_id;
    if v_parent_att is null or v_parent_att is distinct from new.attachment_id then
      raise exception 'Parent proofing annotation belongs to a different attachment';
    end if;
  end if;

  if new.version_id is not null then
    select av.attachment_id into v_ver_att
    from public.attachment_versions av
    where av.id = new.version_id;
    if v_ver_att is null or v_ver_att is distinct from new.attachment_id then
      raise exception 'Attachment version belongs to a different attachment';
    end if;
  end if;

  -- Keep status and resolved_at/resolved_by synchronized
  if new.status = 'resolved' and new.resolved_at is null then
    new.resolved_at := now();
    if new.resolved_by is null then
      new.resolved_by := auth.uid();
    end if;
  elsif new.status = 'open' and new.resolved_at is not null then
    if tg_op = 'UPDATE' and old.status = 'resolved' then
      new.resolved_at := null;
      new.resolved_by := null;
    else
      new.status := 'resolved';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.prepare_proofing_annotation() from public, anon, authenticated;

drop trigger if exists proofing_annotations_prepare on public.proofing_annotations;
create trigger proofing_annotations_prepare
  before insert or update on public.proofing_annotations
  for each row execute function public.prepare_proofing_annotation();

drop policy if exists proofing_annotations_insert on public.proofing_annotations;
create policy proofing_annotations_insert on public.proofing_annotations
  for insert to authenticated
  with check (
    author_id = auth.uid()
    and exists (
      select 1 from public.attachments a
      where a.id = attachment_id
        and public.can_write_workspace(a.workspace_id)
        and public.can_view_task(a.task_id)
        and (
          proofing_annotations.assignee_id is null
          or public.inbox_recipient_is_member(a.workspace_id, proofing_annotations.assignee_id)
        )
    )
  );

drop policy if exists proofing_annotations_update on public.proofing_annotations;
create policy proofing_annotations_update on public.proofing_annotations
  for update to authenticated
  using (
    exists (
      select 1 from public.attachments a
      where a.id = attachment_id
        and public.can_write_workspace(a.workspace_id)
        and public.can_view_task(a.task_id)
    )
  )
  with check (
    exists (
      select 1 from public.attachments a
      where a.id = attachment_id
        and public.can_write_workspace(a.workspace_id)
        and public.can_view_task(a.task_id)
        and (
          proofing_annotations.assignee_id is null
          or public.inbox_recipient_is_member(a.workspace_id, proofing_annotations.assignee_id)
        )
    )
  );

drop policy if exists proofing_annotations_delete on public.proofing_annotations;
create policy proofing_annotations_delete on public.proofing_annotations
  for delete to authenticated
  using (
    exists (
      select 1 from public.attachments a
      where a.id = attachment_id
        and public.can_write_workspace(a.workspace_id)
        and public.can_view_task(a.task_id)
        and (
          proofing_annotations.author_id = auth.uid()
          or public.is_workspace_admin(a.workspace_id)
        )
    )
  );

grant update on table public.proofing_annotations to authenticated;

-- ---------------------------------------------------------------
-- 4. Strict Personal List Owner-Only Isolation + ensure_personal_list RPC
-- ---------------------------------------------------------------
alter table public.lists
  add column if not exists is_personal boolean not null default false;

create index if not exists lists_is_personal_idx
  on public.lists (space_id, is_personal)
  where is_personal = true;

-- Backfill existing Personal Lists
update public.lists l
   set is_personal = true,
       is_private = true,
       owner_id = coalesce(l.owner_id, uws.user_id)
  from public.user_workspace_settings uws
 where uws.personal_list_id = l.id;

create or replace function public.can_access_list_for_user(p_list_id uuid, p_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_space_id uuid;
  v_folder_id uuid;
  v_workspace_id uuid;
  v_space_private boolean;
  v_list_private boolean;
  v_is_personal boolean;
  v_owner_id uuid;
  v_created_by uuid;
  v_personal_owner uuid;
begin
  if p_list_id is null or p_user_id is null then
    return false;
  end if;

  select l.space_id, l.folder_id, l.is_private, l.is_personal, l.owner_id, l.created_by,
         s.workspace_id, s.is_private
  into v_space_id, v_folder_id, v_list_private, v_is_personal, v_owner_id, v_created_by,
       v_workspace_id, v_space_private
  from public.lists l
  join public.spaces s on s.id = l.space_id
  where l.id = p_list_id;

  if v_workspace_id is null or not public._user_belongs_to_workspace(v_workspace_id, p_user_id) then
    return false;
  end if;

  -- Check Personal List ownership FIRST: strictly isolated to its sole owner
  -- (blocked even for Workspace OWNER/ADMIN, other MEMBERs, GUESTs, and Outsiders).
  select uws.user_id into v_personal_owner
  from public.user_workspace_settings uws
  where uws.personal_list_id = p_list_id
  limit 1;

  if v_is_personal or v_personal_owner is not null then
    return coalesce(v_personal_owner, v_owner_id, v_created_by) = p_user_id;
  end if;

  if v_space_private
     and not public.can_see_private_container_for_user(v_workspace_id, p_user_id, v_space_id, null, null) then
    return false;
  end if;

  if v_folder_id is not null and not public.can_access_folder_for_user(v_folder_id, p_user_id) then
    return false;
  end if;

  if v_list_private
     and not public.can_see_private_container_for_user(v_workspace_id, p_user_id, null, null, p_list_id) then
    return false;
  end if;

  return true;
end;
$$;

drop policy if exists lists_select_member on public.lists;
create policy lists_select_member on public.lists
  for select to authenticated
  using (
    case
      when lists.is_personal or exists (
        select 1 from public.user_workspace_settings uws
        where uws.personal_list_id = lists.id
      ) then
        public.can_access_list(lists.id)
      else
        exists (
          select 1 from public.spaces s
          where s.id = lists.space_id
            and public.is_workspace_member(s.workspace_id)
            and (
              s.is_private = false
              or s.created_by = auth.uid()
              or public.can_see_private_container(s.workspace_id, s.id, null, null)
            )
            and (lists.folder_id is null or public.can_access_folder(lists.folder_id))
            and (
              lists.is_private = false
              or lists.created_by = auth.uid()
              or public.can_see_private_container(s.workspace_id, null, null, lists.id)
            )
        )
    end
  );

create or replace function public.ensure_personal_list(p_workspace_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_list_id uuid;
  v_space_id uuid;
begin
  if v_user_id is null or p_workspace_id is null then
    raise exception 'Authentication and workspace are required';
  end if;

  if not public.can_write_workspace(p_workspace_id) then
    raise exception 'Only active workspace members can create a Personal List';
  end if;

  select uws.personal_list_id into v_list_id
  from public.user_workspace_settings uws
  where uws.workspace_id = p_workspace_id
    and uws.user_id = v_user_id;

  if v_list_id is not null and exists (select 1 from public.lists where id = v_list_id) then
    update public.lists
       set is_personal = true,
           is_private = true,
           owner_id = v_user_id
     where id = v_list_id
       and (is_personal = false or is_private = false or owner_id is distinct from v_user_id);
    return v_list_id;
  end if;

  select s.id into v_space_id
  from public.spaces s
  where s.workspace_id = p_workspace_id
  order by s.position asc, s.created_at asc
  limit 1;

  if v_space_id is null then
    raise exception 'No space is available for a Personal List';
  end if;

  insert into public.lists (space_id, name, is_private, is_personal, owner_id, created_by)
  values (v_space_id, 'Personal List', true, true, v_user_id, v_user_id)
  returning id into v_list_id;

  insert into public.user_workspace_settings (workspace_id, user_id, personal_list_id)
  values (p_workspace_id, v_user_id, v_list_id)
  on conflict (workspace_id, user_id)
  do update set personal_list_id = excluded.personal_list_id;

  return v_list_id;
end;
$$;

revoke all on function public.ensure_personal_list(uuid) from public, anon, authenticated;
grant execute on function public.ensure_personal_list(uuid) to authenticated;

-- ---------------------------------------------------------------
-- 5. Realtime publication & REPLICA IDENTITY FULL for Phase 2 tables
-- ---------------------------------------------------------------
do $rt$
declare
  v_table text;
  v_tables text[] := array[
    'custom_task_types',
    'task_relationships',
    'proofing_annotations',
    'attachments',
    'attachment_versions',
    'comments',
    'custom_field_values',
    'personal_priorities',
    'user_workspace_settings'
  ];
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
