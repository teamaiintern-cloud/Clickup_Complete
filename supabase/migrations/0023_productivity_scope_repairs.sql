-- Prompt 1-6 Chat 4 repair: reminder links/files and persisted workload settings.
-- All additions remain scoped by workspace membership and RLS.

alter table public.reminders
  add column if not exists comment_id uuid references public.comments(id) on delete set null,
  add column if not exists attachment_path text,
  add column if not exists attachment_name text;

alter table public.reminders
  drop constraint if exists reminders_attachment_complete;
alter table public.reminders
  add constraint reminders_attachment_complete
  check (
    (attachment_path is null and attachment_name is null)
    or (attachment_path is not null and attachment_name is not null)
  );

alter table public.user_workspace_settings
  add column if not exists workday_start_minutes integer not null default 540,
  add column if not exists workday_end_minutes integer not null default 1020,
  add column if not exists time_off_dates date[] not null default '{}';

alter table public.user_workspace_settings
  drop constraint if exists user_workspace_workday_check;
alter table public.user_workspace_settings
  add constraint user_workspace_workday_check
  check (
    workday_start_minutes between 0 and 1439
    and workday_end_minutes between 1 and 1440
    and workday_start_minutes < workday_end_minutes
  );

drop policy if exists reminders_insert on public.reminders;
create policy reminders_insert on public.reminders
  for insert to authenticated
  with check (
    creator_id = auth.uid()
    and public.can_write_workspace(workspace_id)
    and (assignee_id is null or public.inbox_recipient_is_member(workspace_id, assignee_id))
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

drop policy if exists reminders_update on public.reminders;
create policy reminders_update on public.reminders
  for update to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (creator_id = auth.uid() or assignee_id = auth.uid())
  )
  with check (
    workspace_id in (select public.current_workspace_ids())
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

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'reminder-attachments',
  'reminder-attachments',
  false,
  26214400,
  array[
    'image/png', 'image/jpeg', 'image/gif', 'image/webp',
    'application/pdf', 'video/mp4', 'video/webm', 'video/quicktime',
    'text/plain', 'text/markdown', 'text/css', 'text/javascript',
    'application/json', 'text/csv', 'application/xml', 'text/xml',
    'text/x-python', 'text/x-typescript', 'text/x-java-source',
    'application/typescript'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Path contract: workspace UUID / reminder UUID / unique safe filename.
-- The reminder RLS check permits only its creator or delegated assignee.
create or replace function public.can_access_reminder_object(p_name text)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1
    from public.reminders r
    where r.id::text = (storage.foldername(p_name))[2]
      and r.workspace_id::text = (storage.foldername(p_name))[1]
      and (r.creator_id = auth.uid() or r.assignee_id = auth.uid())
  );
$$;

revoke all on function public.can_access_reminder_object(text) from public, anon;
grant execute on function public.can_access_reminder_object(text) to authenticated;

drop policy if exists reminder_attachments_select on storage.objects;
create policy reminder_attachments_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'reminder-attachments'
    and public.can_access_reminder_object(name)
  );

drop policy if exists reminder_attachments_insert on storage.objects;
create policy reminder_attachments_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'reminder-attachments'
    and public.can_access_reminder_object(name)
  );

drop policy if exists reminder_attachments_update on storage.objects;
create policy reminder_attachments_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'reminder-attachments'
    and public.can_access_reminder_object(name)
  )
  with check (
    bucket_id = 'reminder-attachments'
    and public.can_access_reminder_object(name)
  );

drop policy if exists reminder_attachments_delete on storage.objects;
create policy reminder_attachments_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'reminder-attachments'
    and public.can_access_reminder_object(name)
  );
