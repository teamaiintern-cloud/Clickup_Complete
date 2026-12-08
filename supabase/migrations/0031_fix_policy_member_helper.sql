-- 0031_fix_policy_member_helper.sql
-- RLS policies execute under the authenticated role, so cross-table member
-- checks in policies must call public.inbox_recipient_is_member (which checks
-- caller membership first and is granted to authenticated) rather than the
-- trigger-only _user_belongs_to_workspace helper.

drop policy if exists task_assignees_insert_writer on public.task_assignees;
create policy task_assignees_insert_writer on public.task_assignees
  for insert to authenticated
  with check (
    public.can_view_task(task_id)
    and public.can_write_workspace(public.task_workspace_id(task_id))
    and public.inbox_recipient_is_member(public.task_workspace_id(task_id), user_id)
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
    and public.inbox_recipient_is_member(public.task_workspace_id(task_id), user_id)
  );

drop policy if exists doc_permissions_insert on public.doc_permissions;
create policy doc_permissions_insert on public.doc_permissions
  for insert to authenticated
  with check (
    public.doc_access_level(doc_id) = 'edit'
    and exists (
      select 1 from public.docs d
      where d.id = doc_id
        and public.inbox_recipient_is_member(d.workspace_id, doc_permissions.user_id)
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
        and public.inbox_recipient_is_member(w.workspace_id, whiteboard_permissions.user_id)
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
        and public.inbox_recipient_is_member(c.workspace_id, chat_members.user_id)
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
        and public.inbox_recipient_is_member(t.workspace_id, team_members.user_id)
    )
  );
