-- 0029_rls_security_hardening.sql
-- Phase 0 security & multi-user RLS hardening:
--   R-01: Close cross-tenant inbox_recipient_is_member oracle
--   R-02: Revoke former-member access on docs, whiteboards, dashboards, chat, clips, mind_maps, teams, posts, skills, ai_chats, api_tokens
--   R-03: Block GUEST write escalations on dashboards, comments, reminders, chat mentions, and lock audit_logs to ADMIN/OWNER
--   R-04: Recursive nested private folder access + private container enforcement on UPDATE/DELETE & personal API tokens
--   R-05: Same-workspace validation on forms, doc/whiteboard permissions, chat_members, team_members, custom_field_values, sprint_tasks, goal_targets, time_entries, clips
--   S-01: Fix INSERT...RETURNING on mind_maps & private spaces/folders/lists; add soft_delete_comment RPC
--   S-04: Prevent delete_current_user from orphaning a shared workspace with 0 admins
--   No USING (true) / WITH CHECK (true).

-- ---------------------------------------------------------------
-- 1. Support OWNER role alongside ADMIN / MEMBER / GUEST
-- ---------------------------------------------------------------
do $$
declare
  v_conname text;
begin
  for v_conname in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'workspace_members'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%role%'
  loop
    execute format('alter table public.workspace_members drop constraint if exists %I', v_conname);
  end loop;
end $$;

alter table public.workspace_members
  add constraint workspace_members_role_check
  check (role in ('OWNER', 'ADMIN', 'MEMBER', 'GUEST'));

-- ---------------------------------------------------------------
-- 2. Standardized SECURITY DEFINER membership & role helpers
-- ---------------------------------------------------------------
create or replace function public.is_workspace_member(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.workspace_members wm
    where p_workspace_id is not null
      and wm.workspace_id = p_workspace_id
      and wm.user_id = auth.uid()
  );
$$;

create or replace function public.has_workspace_role(p_workspace_id uuid, p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_workspace_role(p_workspace_id) = any(p_roles), false);
$$;

create or replace function public.is_workspace_admin(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_workspace_role(p_workspace_id) in ('OWNER', 'ADMIN'), false);
$$;

create or replace function public.can_write_workspace(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_workspace_role(p_workspace_id) in ('OWNER', 'ADMIN', 'MEMBER'), false);
$$;

-- Internal-only membership check for triggers & SECURITY DEFINER RPCs (revoked from clients).
create or replace function public._user_belongs_to_workspace(p_workspace_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.workspace_members wm
    where p_workspace_id is not null
      and p_user_id is not null
      and wm.workspace_id = p_workspace_id
      and wm.user_id = p_user_id
  );
$$;

-- R-01: Close cross-tenant membership oracle. Caller must belong to p_workspace_id.
create or replace function public.inbox_recipient_is_member(p_workspace_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (auth.uid() is null or public.is_workspace_member(p_workspace_id))
    and public._user_belongs_to_workspace(p_workspace_id, p_user_id);
$$;

revoke all on function public.is_workspace_member(uuid) from public, anon, authenticated;
revoke all on function public.has_workspace_role(uuid, text[]) from public, anon, authenticated;
revoke all on function public._user_belongs_to_workspace(uuid, uuid) from public, anon, authenticated;
grant execute on function public.is_workspace_member(uuid) to authenticated;
grant execute on function public.has_workspace_role(uuid, text[]) to authenticated;
grant execute on function public.is_workspace_admin(uuid) to authenticated;
grant execute on function public.can_write_workspace(uuid) to authenticated;
grant execute on function public.inbox_recipient_is_member(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------
-- 3. Recursive private container helpers & creator tracking (R-04, S-01)
-- ---------------------------------------------------------------
alter table public.spaces add column if not exists created_by uuid references auth.users(id) on delete set null;
alter table public.folders add column if not exists created_by uuid references auth.users(id) on delete set null;
alter table public.lists add column if not exists created_by uuid references auth.users(id) on delete set null;

create or replace function public.set_container_created_by()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.created_by is null and auth.uid() is not null then
    new.created_by := auth.uid();
  end if;
  return new;
end;
$$;

revoke all on function public.set_container_created_by() from public, anon, authenticated;

drop trigger if exists spaces_set_created_by on public.spaces;
create trigger spaces_set_created_by
  before insert on public.spaces
  for each row execute function public.set_container_created_by();

drop trigger if exists folders_set_created_by on public.folders;
create trigger folders_set_created_by
  before insert on public.folders
  for each row execute function public.set_container_created_by();

drop trigger if exists lists_set_created_by on public.lists;
create trigger lists_set_created_by
  before insert on public.lists
  for each row execute function public.set_container_created_by();

create or replace function public.can_see_private_container_for_user(
  p_workspace_id uuid,
  p_user_id uuid,
  p_space_id uuid,
  p_folder_id uuid,
  p_list_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.user_id = p_user_id
      and (
        wm.role in ('OWNER', 'ADMIN')
        or exists (
          select 1
          from public.container_access ca
          where ca.user_id = p_user_id
            and ca.workspace_id = p_workspace_id
            and (
              (p_space_id is not null and ca.space_id = p_space_id)
              or (p_folder_id is not null and ca.folder_id = p_folder_id)
              or (p_list_id is not null and ca.list_id = p_list_id)
            )
        )
      )
  );
$$;

create or replace function public.can_see_private_container(
  p_workspace_id uuid,
  p_space_id uuid,
  p_folder_id uuid,
  p_list_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and public.can_see_private_container_for_user(
      p_workspace_id,
      auth.uid(),
      p_space_id,
      p_folder_id,
      p_list_id
    );
$$;

create or replace function public.can_access_folder_for_user(p_folder_id uuid, p_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_space_id uuid;
  v_workspace_id uuid;
  v_space_private boolean;
  v_blocked boolean;
begin
  if p_folder_id is null or p_user_id is null then
    return false;
  end if;

  select f.space_id, s.workspace_id, s.is_private
  into v_space_id, v_workspace_id, v_space_private
  from public.folders f
  join public.spaces s on s.id = f.space_id
  where f.id = p_folder_id;

  if v_workspace_id is null or not public._user_belongs_to_workspace(v_workspace_id, p_user_id) then
    return false;
  end if;

  if v_space_private
     and not public.can_see_private_container_for_user(v_workspace_id, p_user_id, v_space_id, null, null) then
    return false;
  end if;

  -- Walk the entire folder ancestry; every private ancestor must be accessible.
  with recursive ancestors as (
    select f.id, f.parent_folder_id, f.is_private, f.created_by, 1 as depth
    from public.folders f
    where f.id = p_folder_id
    union all
    select p.id, p.parent_folder_id, p.is_private, p.created_by, a.depth + 1
    from public.folders p
    join ancestors a on a.parent_folder_id = p.id
    where a.depth < 25
  )
  select exists (
    select 1
    from ancestors a
    where a.is_private = true
      and not public.can_see_private_container_for_user(v_workspace_id, p_user_id, null, a.id, null)
  ) into v_blocked;

  return not coalesce(v_blocked, true);
end;
$$;

create or replace function public.can_access_folder(p_folder_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and public.can_access_folder_for_user(p_folder_id, auth.uid());
$$;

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
begin
  if p_list_id is null or p_user_id is null then
    return false;
  end if;

  select l.space_id, l.folder_id, l.is_private, s.workspace_id, s.is_private
  into v_space_id, v_folder_id, v_list_private, v_workspace_id, v_space_private
  from public.lists l
  join public.spaces s on s.id = l.space_id
  where l.id = p_list_id;

  if v_workspace_id is null or not public._user_belongs_to_workspace(v_workspace_id, p_user_id) then
    return false;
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

  -- Personal Lists are strictly private to their owner.
  if exists (
    select 1
    from public.user_workspace_settings uws
    where uws.personal_list_id = p_list_id
      and uws.user_id <> p_user_id
  ) then
    return false;
  end if;

  return true;
end;
$$;

create or replace function public.can_access_list(p_list_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and public.can_access_list_for_user(p_list_id, auth.uid());
$$;

create or replace function public.can_view_task_for_user(p_task_id uuid, p_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_list_id uuid;
  v_creator_id uuid;
  v_is_private boolean;
begin
  if p_task_id is null or p_user_id is null then
    return false;
  end if;

  select t.list_id, t.creator_id, t.is_private
  into v_list_id, v_creator_id, v_is_private
  from public.tasks t
  where t.id = p_task_id;

  if v_list_id is null then
    return false;
  end if;

  if not public.can_access_list_for_user(v_list_id, p_user_id) then
    return false;
  end if;

  if not v_is_private then
    return true;
  end if;

  if v_creator_id = p_user_id then
    return true;
  end if;

  return exists (
    select 1 from public.task_assignees ta
    where ta.task_id = p_task_id and ta.user_id = p_user_id
  ) or exists (
    select 1 from public.task_watchers tw
    where tw.task_id = p_task_id and tw.user_id = p_user_id
  );
end;
$$;

create or replace function public.can_view_task(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and public.can_view_task_for_user(p_task_id, auth.uid());
$$;

revoke all on function public.can_see_private_container_for_user(uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.can_access_folder_for_user(uuid, uuid) from public, anon, authenticated;
revoke all on function public.can_access_list_for_user(uuid, uuid) from public, anon, authenticated;
revoke all on function public.can_view_task_for_user(uuid, uuid) from public, anon, authenticated;
revoke all on function public.can_access_folder(uuid) from public, anon, authenticated;
revoke all on function public.can_access_list(uuid) from public, anon, authenticated;
grant execute on function public.can_access_folder(uuid) to authenticated;
grant execute on function public.can_access_list(uuid) to authenticated;
grant execute on function public.can_view_task(uuid) to authenticated;

-- Harden spaces/folders/lists/tasks/subtasks/task_assignees/sprint_tasks/space_clickapps policies
drop policy if exists spaces_select_member on public.spaces;
create policy spaces_select_member on public.spaces
  for select to authenticated
  using (
    public.is_workspace_member(workspace_id)
    and (
      is_private = false
      or created_by = auth.uid()
      or public.can_see_private_container(workspace_id, id, null, null)
    )
  );

drop policy if exists spaces_update_writer on public.spaces;
create policy spaces_update_writer on public.spaces
  for update to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and (
      is_private = false
      or created_by = auth.uid()
      or public.can_see_private_container(workspace_id, id, null, null)
    )
  )
  with check (public.can_write_workspace(workspace_id));

drop policy if exists spaces_delete_writer on public.spaces;
create policy spaces_delete_writer on public.spaces
  for delete to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and (
      is_private = false
      or created_by = auth.uid()
      or public.can_see_private_container(workspace_id, id, null, null)
    )
  );

drop policy if exists folders_select_member on public.folders;
create policy folders_select_member on public.folders
  for select to authenticated
  using (
    exists (
      select 1 from public.spaces s
      where s.id = folders.space_id
        and public.is_workspace_member(s.workspace_id)
        and (
          s.is_private = false
          or s.created_by = auth.uid()
          or public.can_see_private_container(s.workspace_id, s.id, null, null)
        )
        and (
          folders.parent_folder_id is null
          or public.can_access_folder(folders.parent_folder_id)
        )
        and (
          folders.is_private = false
          or folders.created_by = auth.uid()
          or public.can_see_private_container(s.workspace_id, null, folders.id, null)
        )
    )
  );

drop policy if exists folders_insert_writer on public.folders;
create policy folders_insert_writer on public.folders
  for insert to authenticated
  with check (
    exists (
      select 1 from public.spaces s
      where s.id = space_id
        and public.can_write_workspace(s.workspace_id)
        and (
          s.is_private = false
          or s.created_by = auth.uid()
          or public.can_see_private_container(s.workspace_id, s.id, null, null)
        )
    )
    and (parent_folder_id is null or public.can_access_folder(parent_folder_id))
  );

drop policy if exists folders_update_writer on public.folders;
create policy folders_update_writer on public.folders
  for update to authenticated
  using (
    public.can_access_folder(id)
    and exists (
      select 1 from public.spaces s
      where s.id = space_id and public.can_write_workspace(s.workspace_id)
    )
  )
  with check (
    exists (
      select 1 from public.spaces s
      where s.id = space_id and public.can_write_workspace(s.workspace_id)
    )
    and (parent_folder_id is null or public.can_access_folder(parent_folder_id))
  );

drop policy if exists folders_delete_writer on public.folders;
create policy folders_delete_writer on public.folders
  for delete to authenticated
  using (
    public.can_access_folder(id)
    and exists (
      select 1 from public.spaces s
      where s.id = space_id and public.can_write_workspace(s.workspace_id)
    )
  );

drop policy if exists lists_select_member on public.lists;
create policy lists_select_member on public.lists
  for select to authenticated
  using (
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
        and not exists (
          select 1 from public.user_workspace_settings uws
          where uws.personal_list_id = lists.id
            and uws.user_id <> auth.uid()
        )
    )
  );

drop policy if exists lists_insert_writer on public.lists;
create policy lists_insert_writer on public.lists
  for insert to authenticated
  with check (
    exists (
      select 1 from public.spaces s
      where s.id = space_id
        and public.can_write_workspace(s.workspace_id)
        and (
          s.is_private = false
          or s.created_by = auth.uid()
          or public.can_see_private_container(s.workspace_id, s.id, null, null)
        )
    )
    and (folder_id is null or public.can_access_folder(folder_id))
  );

drop policy if exists lists_update_writer on public.lists;
create policy lists_update_writer on public.lists
  for update to authenticated
  using (
    public.can_access_list(id)
    and exists (
      select 1 from public.spaces s
      where s.id = space_id and public.can_write_workspace(s.workspace_id)
    )
  )
  with check (
    exists (
      select 1 from public.spaces s
      where s.id = space_id and public.can_write_workspace(s.workspace_id)
    )
    and (folder_id is null or public.can_access_folder(folder_id))
  );

drop policy if exists lists_delete_writer on public.lists;
create policy lists_delete_writer on public.lists
  for delete to authenticated
  using (
    public.can_access_list(id)
    and exists (
      select 1 from public.spaces s
      where s.id = space_id and public.can_write_workspace(s.workspace_id)
    )
  );

-- Task SELECT stays inline for INSERT ... RETURNING compatibility, using recursive can_access_list
drop policy if exists tasks_select_member on public.tasks;
create policy tasks_select_member on public.tasks
  for select to authenticated
  using (
    public.can_access_list(tasks.list_id)
    and (
      is_private = false
      or creator_id = auth.uid()
      or public.can_view_private_task(id, list_id, creator_id)
    )
  );

drop policy if exists tasks_insert_writer on public.tasks;
create policy tasks_insert_writer on public.tasks
  for insert to authenticated
  with check (
    creator_id = auth.uid()
    and public.can_access_list(list_id)
    and exists (
      select 1 from public.lists l
      join public.spaces s on s.id = l.space_id
      where l.id = list_id and public.can_write_workspace(s.workspace_id)
    )
  );

drop policy if exists tasks_update_writer on public.tasks;
create policy tasks_update_writer on public.tasks
  for update to authenticated
  using (
    public.can_access_list(list_id)
    and (is_private = false or creator_id = auth.uid() or public.can_view_private_task(id, list_id, creator_id))
    and exists (
      select 1 from public.lists l
      join public.spaces s on s.id = l.space_id
      where l.id = list_id and public.can_write_workspace(s.workspace_id)
    )
  )
  with check (
    public.can_access_list(list_id)
    and exists (
      select 1 from public.lists l
      join public.spaces s on s.id = l.space_id
      where l.id = list_id and public.can_write_workspace(s.workspace_id)
    )
  );

drop policy if exists tasks_delete_writer on public.tasks;
create policy tasks_delete_writer on public.tasks
  for delete to authenticated
  using (
    public.can_access_list(list_id)
    and (is_private = false or creator_id = auth.uid() or public.can_view_private_task(id, list_id, creator_id))
    and exists (
      select 1 from public.lists l
      join public.spaces s on s.id = l.space_id
      where l.id = list_id and public.can_write_workspace(s.workspace_id)
    )
  );

drop policy if exists subtasks_select_member on public.subtasks;
create policy subtasks_select_member on public.subtasks
  for select to authenticated
  using (public.can_view_task(task_id));

drop policy if exists subtasks_insert_writer on public.subtasks;
create policy subtasks_insert_writer on public.subtasks
  for insert to authenticated
  with check (
    public.can_view_task(task_id)
    and public.can_write_workspace(public.task_workspace_id(task_id))
  );

drop policy if exists subtasks_update_writer on public.subtasks;
create policy subtasks_update_writer on public.subtasks
  for update to authenticated
  using (
    public.can_view_task(task_id)
    and public.can_write_workspace(public.task_workspace_id(task_id))
  )
  with check (
    public.can_view_task(task_id)
    and public.can_write_workspace(public.task_workspace_id(task_id))
  );

drop policy if exists subtasks_delete_writer on public.subtasks;
create policy subtasks_delete_writer on public.subtasks
  for delete to authenticated
  using (
    public.can_view_task(task_id)
    and public.can_write_workspace(public.task_workspace_id(task_id))
  );

drop policy if exists task_assignees_select_member on public.task_assignees;
create policy task_assignees_select_member on public.task_assignees
  for select to authenticated
  using (public.can_view_task(task_id));

drop policy if exists task_assignees_insert_writer on public.task_assignees;
create policy task_assignees_insert_writer on public.task_assignees
  for insert to authenticated
  with check (
    public.can_view_task(task_id)
    and public.can_write_workspace(public.task_workspace_id(task_id))
    and public._user_belongs_to_workspace(public.task_workspace_id(task_id), user_id)
  );

drop policy if exists task_assignees_update_writer on public.task_assignees;
create policy task_assignees_update_writer on public.task_assignees
  for update to authenticated
  using (
    public.can_view_task(task_id)
    and public.can_write_workspace(public.task_workspace_id(task_id))
  )
  with check (
    public.can_view_task(task_id)
    and public.can_write_workspace(public.task_workspace_id(task_id))
    and public._user_belongs_to_workspace(public.task_workspace_id(task_id), user_id)
  );

drop policy if exists task_assignees_delete_writer on public.task_assignees;
create policy task_assignees_delete_writer on public.task_assignees
  for delete to authenticated
  using (
    public.can_view_task(task_id)
    and public.can_write_workspace(public.task_workspace_id(task_id))
  );

drop policy if exists sprint_tasks_select on public.sprint_tasks;
create policy sprint_tasks_select on public.sprint_tasks
  for select to authenticated
  using (public.can_view_task(task_id));

drop policy if exists sprint_tasks_insert on public.sprint_tasks;
create policy sprint_tasks_insert on public.sprint_tasks
  for insert to authenticated
  with check (
    public.can_view_task(task_id)
    and exists (
      select 1 from public.sprints sp
      join public.sprint_folders sf on sf.id = sp.folder_id
      where sp.id = sprint_id
        and sf.workspace_id = public.task_workspace_id(task_id)
        and public.can_write_workspace(sf.workspace_id)
    )
  );

drop policy if exists sprint_tasks_update on public.sprint_tasks;
create policy sprint_tasks_update on public.sprint_tasks
  for update to authenticated
  using (
    public.can_view_task(task_id)
    and exists (
      select 1 from public.sprints sp
      join public.sprint_folders sf on sf.id = sp.folder_id
      where sp.id = sprint_id and public.can_write_workspace(sf.workspace_id)
    )
  )
  with check (
    public.can_view_task(task_id)
    and exists (
      select 1 from public.sprints sp
      join public.sprint_folders sf on sf.id = sp.folder_id
      where sp.id = sprint_id
        and sf.workspace_id = public.task_workspace_id(task_id)
        and public.can_write_workspace(sf.workspace_id)
    )
  );

drop policy if exists sprint_tasks_delete on public.sprint_tasks;
create policy sprint_tasks_delete on public.sprint_tasks
  for delete to authenticated
  using (
    public.can_view_task(task_id)
    and exists (
      select 1 from public.sprints sp
      join public.sprint_folders sf on sf.id = sp.folder_id
      where sp.id = sprint_id and public.can_write_workspace(sf.workspace_id)
    )
  );

drop policy if exists space_clickapps_select on public.space_clickapps;
create policy space_clickapps_select on public.space_clickapps
  for select to authenticated
  using (
    exists (
      select 1 from public.spaces s
      where s.id = space_id
        and public.is_workspace_member(s.workspace_id)
        and (s.is_private = false or s.created_by = auth.uid() or public.can_see_private_container(s.workspace_id, s.id, null, null))
    )
  );

drop policy if exists space_clickapps_insert on public.space_clickapps;
create policy space_clickapps_insert on public.space_clickapps
  for insert to authenticated
  with check (
    exists (
      select 1 from public.spaces s
      where s.id = space_id
        and public.can_write_workspace(s.workspace_id)
        and (s.is_private = false or s.created_by = auth.uid() or public.can_see_private_container(s.workspace_id, s.id, null, null))
    )
  );

drop policy if exists space_clickapps_update on public.space_clickapps;
create policy space_clickapps_update on public.space_clickapps
  for update to authenticated
  using (
    exists (
      select 1 from public.spaces s
      where s.id = space_id
        and public.can_write_workspace(s.workspace_id)
        and (s.is_private = false or s.created_by = auth.uid() or public.can_see_private_container(s.workspace_id, s.id, null, null))
    )
  )
  with check (
    exists (
      select 1 from public.spaces s
      where s.id = space_id
        and public.can_write_workspace(s.workspace_id)
        and (s.is_private = false or s.created_by = auth.uid() or public.can_see_private_container(s.workspace_id, s.id, null, null))
    )
  );

-- ---------------------------------------------------------------
-- 4. Fix R-02 (Former members) & R-03 (GUEST escalations) & S-01 (mind_maps)
-- ---------------------------------------------------------------
create or replace function public.doc_access_level(p_doc_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_doc public.docs%rowtype;
  v_grant text;
begin
  select * into v_doc from public.docs d where d.id = p_doc_id;
  if v_doc.id is null or auth.uid() is null then
    return null;
  end if;
  -- Must still be an active member of the workspace.
  if not public.is_workspace_member(v_doc.workspace_id) then
    return null;
  end if;
  if v_doc.created_by = auth.uid() then
    return case when public.can_write_workspace(v_doc.workspace_id) then 'edit' else 'view' end;
  end if;
  select p.access into v_grant
  from public.doc_permissions p
  where p.doc_id = v_doc.id and p.user_id = auth.uid();
  if v_grant is not null then
    return v_grant;
  end if;
  if v_doc.visibility = 'private' then
    return null;
  end if;
  if public.is_workspace_admin(v_doc.workspace_id) then
    return 'edit';
  end if;
  return 'view';
end;
$$;

drop policy if exists docs_select on public.docs;
create policy docs_select on public.docs
  for select to authenticated
  using (
    public.is_workspace_member(workspace_id)
    and (
      created_by = auth.uid()
      or public.doc_access_level(id) is not null
    )
  );

create or replace function public.whiteboard_access_level(p_whiteboard_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_board public.whiteboards%rowtype;
  v_grant text;
begin
  select * into v_board from public.whiteboards w where w.id = p_whiteboard_id;
  if v_board.id is null or auth.uid() is null then
    return null;
  end if;
  if not public.is_workspace_member(v_board.workspace_id) then
    return null;
  end if;
  if v_board.created_by = auth.uid() then
    return case when public.can_write_workspace(v_board.workspace_id) then 'edit' else 'view' end;
  end if;
  select p.access into v_grant
  from public.whiteboard_permissions p
  where p.whiteboard_id = v_board.id and p.user_id = auth.uid();
  if v_grant is not null then
    return v_grant;
  end if;
  if v_board.visibility = 'private' then
    return null;
  end if;
  if public.is_workspace_admin(v_board.workspace_id) then
    return 'edit';
  end if;
  return 'view';
end;
$$;

drop policy if exists whiteboards_select on public.whiteboards;
create policy whiteboards_select on public.whiteboards
  for select to authenticated
  using (
    public.is_workspace_member(workspace_id)
    and (
      created_by = auth.uid()
      or public.whiteboard_access_level(id) is not null
    )
  );

-- Dashboards: restore can_write_workspace so GUESTs cannot create/mutate dashboards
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
  if not public.can_write_workspace(v.workspace_id) then
    return false;
  end if;
  return v.created_by = auth.uid() or public.is_workspace_admin(v.workspace_id);
end;
$$;

drop policy if exists dashboards_insert on public.dashboards;
create policy dashboards_insert on public.dashboards
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.can_write_workspace(workspace_id)
  );

drop policy if exists dashboards_update on public.dashboards;
create policy dashboards_update on public.dashboards
  for update to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and (created_by = auth.uid() or public.is_workspace_admin(workspace_id))
  )
  with check (
    public.can_write_workspace(workspace_id)
    and (created_by = auth.uid() or public.is_workspace_admin(workspace_id))
  );

drop policy if exists dashboards_delete on public.dashboards;
create policy dashboards_delete on public.dashboards
  for delete to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and (created_by = auth.uid() or public.is_workspace_admin(workspace_id))
  );

-- Mind maps: inline created_by = auth.uid() for INSERT ... RETURNING + active workspace check
drop policy if exists mind_maps_select on public.mind_maps;
create policy mind_maps_select on public.mind_maps
  for select to authenticated
  using (
    public.is_workspace_member(workspace_id)
    and (
      created_by = auth.uid()
      or public.mind_map_can_read(id)
    )
  );

drop policy if exists mind_maps_delete on public.mind_maps;
create policy mind_maps_delete on public.mind_maps
  for delete to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and (created_by = auth.uid() or public.is_workspace_admin(workspace_id))
  );

-- Active workspace membership on remaining UPDATE/DELETE policies (R-02)
drop policy if exists meetings_delete on public.meetings;
create policy meetings_delete on public.meetings
  for delete to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and (created_by = auth.uid() or public.is_workspace_admin(workspace_id))
  );

drop policy if exists clips_delete on public.clips;
create policy clips_delete on public.clips
  for delete to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and (created_by = auth.uid() or public.is_workspace_admin(workspace_id))
  );

drop policy if exists custom_mcps_delete on public.custom_mcps;
create policy custom_mcps_delete on public.custom_mcps
  for delete to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and (user_id = auth.uid() or public.is_workspace_admin(workspace_id))
  );

drop policy if exists posts_delete on public.posts;
create policy posts_delete on public.posts
  for delete to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and (author_id = auth.uid() or public.is_workspace_admin(workspace_id))
  );

drop policy if exists skills_delete on public.skills;
create policy skills_delete on public.skills
  for delete to authenticated
  using (
    user_id = auth.uid()
    and public.can_write_workspace(workspace_id)
  );

drop policy if exists ai_chats_delete on public.ai_chats;
create policy ai_chats_delete on public.ai_chats
  for delete to authenticated
  using (
    user_id = auth.uid()
    and public.is_workspace_member(workspace_id)
  );

drop policy if exists teams_delete on public.teams;
create policy teams_delete on public.teams
  for delete to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and (created_by = auth.uid() or public.is_workspace_admin(workspace_id))
  );

drop policy if exists api_tokens_select on public.api_tokens;
create policy api_tokens_select on public.api_tokens
  for select to authenticated
  using (
    user_id = auth.uid()
    and public.is_workspace_member(workspace_id)
  );

drop policy if exists api_tokens_update on public.api_tokens;
create policy api_tokens_update on public.api_tokens
  for update to authenticated
  using (
    user_id = auth.uid()
    and public.is_workspace_member(workspace_id)
  )
  with check (
    user_id = auth.uid()
    and public.is_workspace_member(workspace_id)
  );

drop policy if exists user_open_tasks_select on public.user_open_tasks;
create policy user_open_tasks_select on public.user_open_tasks
  for select to authenticated
  using (user_id = auth.uid() and public.is_workspace_member(workspace_id));

drop policy if exists user_open_tasks_update on public.user_open_tasks;
create policy user_open_tasks_update on public.user_open_tasks
  for update to authenticated
  using (user_id = auth.uid() and public.is_workspace_member(workspace_id))
  with check (user_id = auth.uid() and public.is_workspace_member(workspace_id));

drop policy if exists user_open_tasks_delete on public.user_open_tasks;
create policy user_open_tasks_delete on public.user_open_tasks
  for delete to authenticated
  using (user_id = auth.uid() and public.is_workspace_member(workspace_id));

-- Comments: block GUEST writes & add soft_delete_comment RPC (R-03, S-01)
drop policy if exists comments_update on public.comments;
create policy comments_update on public.comments
  for update to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and public.can_view_task(task_id)
    and (
      author_id = auth.uid()
      or assignee_id = auth.uid()
      or public.is_workspace_admin(workspace_id)
    )
  )
  with check (
    public.can_write_workspace(workspace_id)
    and public.can_view_task(task_id)
    and (
      author_id = auth.uid()
      or assignee_id = auth.uid()
      or public.is_workspace_admin(workspace_id)
    )
  );

drop policy if exists comments_delete on public.comments;
create policy comments_delete on public.comments
  for delete to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and public.can_view_task(task_id)
    and (author_id = auth.uid() or public.is_workspace_admin(workspace_id))
  );

create or replace function public.soft_delete_comment(p_comment_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_comment public.comments%rowtype;
begin
  if auth.uid() is null or p_comment_id is null then
    return false;
  end if;
  select * into v_comment from public.comments c where c.id = p_comment_id and c.deleted_at is null;
  if v_comment.id is null then
    return false;
  end if;
  if not public.can_write_workspace(v_comment.workspace_id) then
    raise exception 'Permission denied';
  end if;
  if not public.can_view_task(v_comment.task_id) then
    raise exception 'Permission denied';
  end if;
  if v_comment.author_id <> auth.uid() and not public.is_workspace_admin(v_comment.workspace_id) then
    raise exception 'Permission denied';
  end if;
  update public.comments set deleted_at = now() where id = p_comment_id;
  return true;
end;
$$;

revoke all on function public.soft_delete_comment(uuid) from public, anon, authenticated;
grant execute on function public.soft_delete_comment(uuid) to authenticated;

-- Reminders: block GUEST writes & freeze creator_id / workspace_id
create or replace function public.reminders_freeze_immutable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.workspace_id is distinct from old.workspace_id
     or new.creator_id is distinct from old.creator_id then
    raise exception 'Cannot change reminder workspace or creator';
  end if;
  return new;
end;
$$;

revoke all on function public.reminders_freeze_immutable() from public, anon, authenticated;

drop trigger if exists reminders_freeze_immutable on public.reminders;
create trigger reminders_freeze_immutable
  before update on public.reminders
  for each row execute function public.reminders_freeze_immutable();

drop policy if exists reminders_update on public.reminders;
create policy reminders_update on public.reminders
  for update to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and (creator_id = auth.uid() or assignee_id = auth.uid())
  )
  with check (
    public.can_write_workspace(workspace_id)
    and (creator_id = auth.uid() or assignee_id = auth.uid())
    and (
      task_id is null
      or exists (
        select 1 from public.tasks t
        join public.lists l on l.id = t.list_id
        join public.spaces s on s.id = l.space_id
        where t.id = task_id and s.workspace_id = reminders.workspace_id
      )
    )
    and (
      comment_id is null
      or exists (
        select 1 from public.comments c
        where c.id = comment_id
          and c.workspace_id = reminders.workspace_id
          and c.deleted_at is null
          and (reminders.task_id is null or reminders.task_id = c.task_id)
      )
    )
  );

drop policy if exists reminders_delete on public.reminders;
create policy reminders_delete on public.reminders
  for delete to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and (creator_id = auth.uid() or public.is_workspace_admin(workspace_id))
  );

-- Chat mentions: block GUESTs from forging mentions
create or replace function public.notify_chat_mention(
  p_workspace_id uuid,
  p_recipient_id uuid,
  p_title text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_workspace_id is null or p_recipient_id is null then
    return;
  end if;
  if not public.can_write_workspace(p_workspace_id) then
    raise exception 'Permission denied';
  end if;
  perform public.record_inbox_item(
    p_workspace_id,
    p_recipient_id,
    auth.uid(),
    'mention',
    coalesce(nullif(btrim(p_title), ''), 'Mentioned in chat'),
    null,
    null
  );
end;
$$;

-- Audit logs: ADMIN / OWNER only (R-03)
drop policy if exists audit_logs_select on public.audit_logs;
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (public.is_workspace_admin(workspace_id));

-- ---------------------------------------------------------------
-- 5. Cross-workspace linking validation (R-05)
-- ---------------------------------------------------------------
drop policy if exists doc_permissions_insert on public.doc_permissions;
create policy doc_permissions_insert on public.doc_permissions
  for insert to authenticated
  with check (
    public.doc_access_level(doc_id) = 'edit'
    and exists (
      select 1 from public.docs d
      where d.id = doc_id
        and public._user_belongs_to_workspace(d.workspace_id, doc_permissions.user_id)
    )
  );

drop policy if exists whiteboard_permissions_insert on public.whiteboard_permissions;
create policy whiteboard_permissions_insert on public.whiteboard_permissions
  for insert to authenticated
  with check (
    public.whiteboard_access_level(whiteboard_id) = 'edit'
    and exists (
      select 1 from public.whiteboards w
      where w.id = whiteboard_id
        and public._user_belongs_to_workspace(w.workspace_id, whiteboard_permissions.user_id)
    )
  );

drop policy if exists chat_members_insert on public.chat_members;
create policy chat_members_insert on public.chat_members
  for insert to authenticated
  with check (
    public.chat_can_manage(channel_id)
    and exists (
      select 1 from public.chat_channels c
      where c.id = channel_id
        and public._user_belongs_to_workspace(c.workspace_id, chat_members.user_id)
    )
  );

drop policy if exists team_members_insert on public.team_members;
create policy team_members_insert on public.team_members
  for insert to authenticated
  with check (
    exists (
      select 1 from public.teams t
      where t.id = team_id
        and public.can_write_workspace(t.workspace_id)
        and public._user_belongs_to_workspace(t.workspace_id, team_members.user_id)
    )
  );

drop policy if exists forms_insert on public.forms;
create policy forms_insert on public.forms
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.can_write_workspace(workspace_id)
    and exists (
      select 1 from public.lists l
      join public.spaces s on s.id = l.space_id
      where l.id = forms.list_id
        and s.workspace_id = forms.workspace_id
    )
  );

drop policy if exists forms_update on public.forms;
create policy forms_update on public.forms
  for update to authenticated
  using (public.can_write_workspace(workspace_id))
  with check (
    public.can_write_workspace(workspace_id)
    and exists (
      select 1 from public.lists l
      join public.spaces s on s.id = l.space_id
      where l.id = forms.list_id
        and s.workspace_id = forms.workspace_id
    )
  );

drop policy if exists custom_field_values_insert on public.custom_field_values;
create policy custom_field_values_insert on public.custom_field_values
  for insert to authenticated
  with check (
    public.can_view_task(task_id)
    and exists (
      select 1 from public.custom_field_definitions d
      where d.id = field_id
        and d.workspace_id = public.task_workspace_id(task_id)
        and public.can_write_workspace(d.workspace_id)
    )
  );

drop policy if exists custom_field_values_update on public.custom_field_values;
create policy custom_field_values_update on public.custom_field_values
  for update to authenticated
  using (
    public.can_view_task(task_id)
    and exists (
      select 1 from public.custom_field_definitions d
      where d.id = field_id
        and d.workspace_id = public.task_workspace_id(task_id)
        and public.can_write_workspace(d.workspace_id)
    )
  )
  with check (
    public.can_view_task(task_id)
    and exists (
      select 1 from public.custom_field_definitions d
      where d.id = field_id
        and d.workspace_id = public.task_workspace_id(task_id)
        and public.can_write_workspace(d.workspace_id)
    )
  );

drop policy if exists goal_targets_insert on public.goal_targets;
create policy goal_targets_insert on public.goal_targets
  for insert to authenticated
  with check (
    exists (
      select 1 from public.goals g
      where g.id = goal_id
        and public.can_write_workspace(g.workspace_id)
        and (goal_targets.task_id is null or public.task_workspace_id(goal_targets.task_id) = g.workspace_id)
    )
  );

drop policy if exists time_entries_insert on public.time_entries;
create policy time_entries_insert on public.time_entries
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.can_write_workspace(workspace_id)
    and (task_id is null or public.task_workspace_id(task_id) = workspace_id)
  );

drop policy if exists clips_insert on public.clips;
create policy clips_insert on public.clips
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.can_write_workspace(workspace_id)
    and (task_id is null or public.task_workspace_id(task_id) = workspace_id)
  );

-- ---------------------------------------------------------------
-- 6. Fix personal API token RPC (respect container privacy + fail closed)
-- ---------------------------------------------------------------
create or replace function public.tasks_for_personal_token(p_token text)
returns table (
  id uuid,
  task_name text,
  status text,
  priority text,
  list_id uuid,
  workspace_id uuid
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_schema text;
  v_hash text;
  v_user uuid;
  v_ws uuid;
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
    raise exception 'pgcrypto extension unavailable';
  end if;
  execute format(
    'select encode(%I.digest(convert_to($1, ''utf8''), ''sha256''), ''hex'')',
    v_schema
  ) into v_hash using p_token;

  select t.user_id, t.workspace_id into v_user, v_ws
  from public.api_tokens t
  where t.token_hash = v_hash and t.revoked_at is null
  limit 1;

  if v_user is null or not public._user_belongs_to_workspace(v_ws, v_user) then
    raise exception 'Invalid or revoked personal API token' using errcode = '28000';
  end if;

  return query
  select tk.id, tk.task_name, tk.status, tk.priority, tk.list_id, s.workspace_id
  from public.tasks tk
  join public.lists l on l.id = tk.list_id
  join public.spaces s on s.id = l.space_id
  where s.workspace_id = v_ws
    and tk.deleted_at is null
    and tk.archived_at is null
    and public.can_view_task_for_user(tk.id, v_user)
  order by tk.updated_at desc
  limit 500;
end;
$$;

-- ---------------------------------------------------------------
-- 7. Fix last-admin trigger & delete_current_user shared-workspace guard (S-04)
-- ---------------------------------------------------------------
create or replace function public.prevent_removal_of_last_workspace_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid;
  v_admin_count integer;
begin
  if tg_op = 'DELETE' then
    v_workspace_id := old.workspace_id;
    if old.role not in ('OWNER', 'ADMIN') then
      return old;
    end if;

    if not exists (
      select 1 from public.workspaces w where w.id = v_workspace_id
    ) or not exists (
      select 1 from auth.users u where u.id = old.user_id
    ) then
      return old;
    end if;
  elsif tg_op = 'UPDATE' then
    v_workspace_id := old.workspace_id;
    if old.role not in ('OWNER', 'ADMIN')
       or (new.workspace_id = old.workspace_id and new.role in ('OWNER', 'ADMIN')) then
      return new;
    end if;
  else
    return null;
  end if;

  -- Serialize concurrent admin removals on this workspace.
  perform 1 from public.workspaces w where w.id = v_workspace_id for update;

  select count(*)::integer
  into v_admin_count
  from public.workspace_members wm
  where wm.workspace_id = v_workspace_id
    and wm.role in ('OWNER', 'ADMIN');

  if v_admin_count <= 1 then
    raise exception 'workspace must keep at least one ADMIN';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create or replace function public.delete_current_user()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_workspace_id uuid;
  v_other_members integer;
  v_other_admins integer;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  -- Lock caller's workspaces in deterministic order to prevent race conditions.
  for v_workspace_id in
    select wm.workspace_id
    from public.workspace_members wm
    where wm.user_id = v_user_id
    order by wm.workspace_id
  loop
    perform 1 from public.workspaces w where w.id = v_workspace_id for update;

    select
      count(*) filter (where user_id <> v_user_id)::integer,
      count(*) filter (where user_id <> v_user_id and role in ('OWNER', 'ADMIN'))::integer
    into v_other_members, v_other_admins
    from public.workspace_members
    where workspace_id = v_workspace_id;

    if v_other_members > 0 and v_other_admins = 0 then
      raise exception 'Transfer workspace admin ownership before deleting your account';
    end if;

    if v_other_members = 0 then
      delete from public.workspaces where id = v_workspace_id;
    end if;
  end loop;

  delete from public.profiles where id = v_user_id;
  delete from auth.users where id = v_user_id;

  return true;
end;
$$;

revoke all on function public.delete_current_user() from public, anon, authenticated;
grant execute on function public.delete_current_user() to authenticated;
