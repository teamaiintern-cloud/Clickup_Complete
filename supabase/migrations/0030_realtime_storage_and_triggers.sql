-- 0030_realtime_storage_and_triggers.sql
-- Phase 0 Realtime publication, Storage hardening, Trigger fixes & Atomic Reorder RPC:
--   RT-01: Add all collaborative tables to supabase_realtime + REPLICA IDENTITY FULL
--   R-06: Enforce MIME/size limits, strict UUID regex, task_workspace_id match, avatars & doc-media buckets
--   S-02: Fix automation loop guard (depth counter) + validate assignee workspace membership
--   S-03: Harden sanitize_rich_text (word boundaries, slash-attr & unquoted protocol blocking)
--   S-06: Gate scheduled comment notifications, enforce notify_in_app & full mutes, goal target decrement, webhook distinct-status guard
--   S-07: Atomic reorder_entities RPC + missing set_updated_at triggers + composite indexes

-- ---------------------------------------------------------------
-- 1. Realtime publication & REPLICA IDENTITY FULL (RT-01)
-- ---------------------------------------------------------------
do $rt$
declare
  v_table text;
  v_tables text[] := array[
    'tasks', 'subtasks', 'task_assignees', 'task_tags', 'task_watchers', 'task_lists',
    'checklists', 'checklist_items', 'lists', 'folders', 'spaces',
    'custom_statuses', 'tags', 'custom_field_definitions',
    'chat_channels', 'chat_members', 'chat_messages', 'chat_reactions', 'chat_reads', 'meetings',
    'docs', 'doc_pages', 'doc_inline_comments', 'doc_yjs_updates', 'doc_synced_blocks', 'doc_page_synced',
    'sheets', 'sheet_cells',
    'whiteboards', 'whiteboard_items', 'mind_maps', 'mind_map_nodes',
    'dashboards', 'dashboard_widgets',
    'sprints', 'sprint_tasks', 'goals', 'goal_targets', 'time_entries',
    'posts', 'reminders', 'saved_views'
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

-- ---------------------------------------------------------------
-- 2. Storage hardening & new buckets: avatars, doc-media (R-06)
-- ---------------------------------------------------------------
create or replace function public.can_read_attachment_object(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ws text;
  v_task text;
begin
  if p_name is null or auth.uid() is null then
    return false;
  end if;
  v_ws := split_part(p_name, '/', 1);
  v_task := split_part(p_name, '/', 2);
  if v_ws !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    return false;
  end if;
  if v_task !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    return false;
  end if;
  if not public.is_workspace_member(v_ws::uuid) then
    return false;
  end if;
  -- Verify the task actually belongs to the workspace in the storage path.
  if public.task_workspace_id(v_task::uuid) is distinct from v_ws::uuid then
    return false;
  end if;
  return public.can_view_task(v_task::uuid);
end;
$$;

create or replace function public.can_read_doc_cover(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when split_part(p_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    then public.doc_access_level(split_part(p_name, '/', 1)::uuid) is not null
    else false
  end;
$$;

create or replace function public.can_write_doc_cover(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when split_part(p_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    then public.doc_access_level(split_part(p_name, '/', 1)::uuid) = 'edit'
    else false
  end;
$$;

create or replace function public.can_read_whiteboard_asset(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when split_part(p_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    then public.whiteboard_access_level(split_part(p_name, '/', 1)::uuid) is not null
    else false
  end;
$$;

create or replace function public.can_write_whiteboard_asset(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when split_part(p_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    then public.whiteboard_access_level(split_part(p_name, '/', 1)::uuid) = 'edit'
    else false
  end;
$$;

create or replace function public.can_read_chat_asset(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when split_part(p_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    then public.chat_can_read(split_part(p_name, '/', 1)::uuid)
    else false
  end;
$$;

create or replace function public.can_write_chat_asset(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when split_part(p_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    then public.chat_can_post(split_part(p_name, '/', 1)::uuid)
    else false
  end;
$$;

create or replace function public.can_write_clip_asset(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.clips c
    where c.id::text = split_part(p_name, '/', 1)
      and public.can_write_workspace(c.workspace_id)
      and (c.created_by = auth.uid() or public.is_workspace_admin(c.workspace_id))
  );
$$;

create or replace function public.can_write_reminder_object(p_name text)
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
      and public.can_write_workspace(r.workspace_id)
      and (r.creator_id = auth.uid() or r.assignee_id = auth.uid())
  );
$$;

revoke all on function public.can_write_reminder_object(text) from public, anon;
grant execute on function public.can_write_reminder_object(text) to authenticated;

drop policy if exists reminder_attachments_insert on storage.objects;
create policy reminder_attachments_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'reminder-attachments' and public.can_write_reminder_object(name));

drop policy if exists reminder_attachments_update on storage.objects;
create policy reminder_attachments_update on storage.objects
  for update to authenticated
  using (bucket_id = 'reminder-attachments' and public.can_write_reminder_object(name))
  with check (bucket_id = 'reminder-attachments' and public.can_write_reminder_object(name));

drop policy if exists reminder_attachments_delete on storage.objects;
create policy reminder_attachments_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'reminder-attachments' and public.can_write_reminder_object(name));

do $buckets$
begin
  if to_regnamespace('storage') is null then
    raise exception 'storage schema is required';
  end if;

  -- Enforce MIME & size limits on chat-attachments and clips
  update storage.buckets
     set public = false,
         file_size_limit = 26214400,
         allowed_mime_types = array[
           'image/png', 'image/jpeg', 'image/gif', 'image/webp',
           'application/pdf', 'video/mp4', 'video/webm', 'video/quicktime',
           'audio/webm', 'audio/ogg', 'audio/mpeg',
           'text/plain', 'text/markdown', 'text/csv', 'application/json',
           'application/zip', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
           'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
         ]
   where id = 'chat-attachments';

  update storage.buckets
     set public = false,
         file_size_limit = 104857600,
         allowed_mime_types = array['video/webm', 'video/mp4', 'video/quicktime', 'audio/webm', 'audio/ogg', 'audio/mpeg']
   where id = 'clips';

  -- New buckets: avatars & doc-media
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values (
    'avatars', 'avatars', false, 5242880,
    array['image/png', 'image/jpeg', 'image/webp']
  )
  on conflict (id) do update set
    public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values (
    'doc-media', 'doc-media', false, 10485760,
    array['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf']
  )
  on conflict (id) do update set
    public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
end
$buckets$;

drop policy if exists chat_attachments_update on storage.objects;
create policy chat_attachments_update on storage.objects
  for update to authenticated
  using (bucket_id = 'chat-attachments' and public.can_write_chat_asset(name))
  with check (bucket_id = 'chat-attachments' and public.can_write_chat_asset(name));

drop policy if exists clips_objects_update on storage.objects;
create policy clips_objects_update on storage.objects
  for update to authenticated
  using (bucket_id = 'clips' and public.can_write_clip_asset(name))
  with check (bucket_id = 'clips' and public.can_write_clip_asset(name));

drop policy if exists avatars_select on storage.objects;
create policy avatars_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'avatars'
    and (
      split_part(name, '/', 1) = auth.uid()::text
      or exists (
        select 1
        from public.workspace_members me
        join public.workspace_members other on other.workspace_id = me.workspace_id
        where me.user_id = auth.uid()
          and other.user_id::text = split_part(name, '/', 1)
      )
    )
  );

drop policy if exists avatars_insert on storage.objects;
create policy avatars_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and split_part(name, '/', 1) = auth.uid()::text);

drop policy if exists avatars_update on storage.objects;
create policy avatars_update on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and split_part(name, '/', 1) = auth.uid()::text)
  with check (bucket_id = 'avatars' and split_part(name, '/', 1) = auth.uid()::text);

drop policy if exists avatars_delete on storage.objects;
create policy avatars_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and split_part(name, '/', 1) = auth.uid()::text);

drop policy if exists doc_media_select on storage.objects;
create policy doc_media_select on storage.objects
  for select to authenticated
  using (bucket_id = 'doc-media' and public.can_read_doc_cover(name));

drop policy if exists doc_media_insert on storage.objects;
create policy doc_media_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'doc-media' and public.can_write_doc_cover(name));

drop policy if exists doc_media_update on storage.objects;
create policy doc_media_update on storage.objects
  for update to authenticated
  using (bucket_id = 'doc-media' and public.can_write_doc_cover(name))
  with check (bucket_id = 'doc-media' and public.can_write_doc_cover(name));

drop policy if exists doc_media_delete on storage.objects;
create policy doc_media_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'doc-media' and public.can_write_doc_cover(name));

-- ---------------------------------------------------------------
-- 3. Trigger fixes: automations, notifications, goals, webhooks, sanitization
-- ---------------------------------------------------------------
-- S-02: Depth-counted automation loop guard (resets cleanly so multi-row txns work)
create or replace function public.run_task_automations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_depth integer;
  v_ws uuid;
  v_auto public.automations%rowtype;
  v_action jsonb;
  v_user uuid;
  v_trigger text;
begin
  v_depth := coalesce(nullif(current_setting('clickup.automation_depth', true), ''), '0')::integer;
  if v_depth >= 3 then
    return new;
  end if;

  v_ws := public.task_workspace_id(new.id);
  if v_ws is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_trigger := 'task_created';
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    v_trigger := 'status_changed';
  else
    return new;
  end if;

  perform set_config('clickup.automation_depth', (v_depth + 1)::text, true);
  begin
    for v_auto in
      select * from public.automations a
      where a.workspace_id = v_ws
        and a.enabled
        and a.trigger_kind = v_trigger
    loop
      if v_auto.conditions ? 'list_id'
         and (v_auto.conditions->>'list_id') is distinct from new.list_id::text then
        continue;
      end if;
      if v_auto.conditions ? 'status'
         and (v_auto.conditions->>'status') is distinct from new.status then
        continue;
      end if;

      for v_action in select value from jsonb_array_elements(coalesce(v_auto.actions, '[]'::jsonb))
      loop
        if v_action->>'type' = 'assign'
           and coalesce(v_action->>'user_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
          v_user := (v_action->>'user_id')::uuid;
          if public._user_belongs_to_workspace(v_ws, v_user) then
            insert into public.task_assignees (task_id, user_id)
            values (new.id, v_user)
            on conflict (task_id, user_id) do nothing;
          end if;
        elsif v_action->>'type' = 'inbox'
           and coalesce(v_action->>'user_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
          v_user := (v_action->>'user_id')::uuid;
          perform public.record_inbox_item(
            v_ws,
            v_user,
            auth.uid(),
            'assignment',
            coalesce(nullif(v_action->>'title', ''), 'Automation update'),
            new.id,
            null
          );
        end if;
      end loop;

      insert into public.automation_runs (automation_id, task_id)
      values (v_auto.id, new.id);
    end loop;
  exception when others then
    perform set_config('clickup.automation_depth', v_depth::text, true);
    raise;
  end;

  perform set_config('clickup.automation_depth', v_depth::text, true);
  return new;
end;
$$;

-- S-06: Enforce notify_in_app preference & mute ALL task-scoped kinds
create or replace function public.record_inbox_item(
  p_workspace_id uuid,
  p_recipient_id uuid,
  p_actor_id uuid,
  p_kind text,
  p_title text,
  p_task_id uuid,
  p_comment_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_in_app boolean;
begin
  if p_recipient_id is null or p_workspace_id is null then
    return;
  end if;
  if p_actor_id is not null and p_recipient_id = p_actor_id then
    return;
  end if;
  if not public._user_belongs_to_workspace(p_workspace_id, p_recipient_id) then
    return;
  end if;
  if not exists (select 1 from auth.users u where u.id = p_recipient_id) then
    return;
  end if;

  -- Respect user's in-app notification toggle
  select coalesce(uws.notify_in_app, true)
  into v_in_app
  from public.user_workspace_settings uws
  where uws.workspace_id = p_workspace_id
    and uws.user_id = p_recipient_id;
  if coalesce(v_in_app, true) = false then
    return;
  end if;

  -- Suppress all task-scoped kinds for muted tasks
  if p_task_id is not null
     and exists (
       select 1 from public.inbox_mutes m
       where m.user_id = p_recipient_id and m.task_id = p_task_id
     ) then
    return;
  end if;

  insert into public.inbox_items (
    workspace_id, recipient_id, actor_id, kind, title, task_id, comment_id
  ) values (
    p_workspace_id, p_recipient_id, p_actor_id, p_kind,
    pg_catalog.left(btrim(p_title), 500), p_task_id, p_comment_id
  );
exception
  when foreign_key_violation then
    return;
end;
$$;

-- Gate scheduled comment mention/reply notifications & respect private task visibility
create or replace function public.notify_comment_mentions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recipient uuid;
  v_name text;
begin
  if new.scheduled_send_at is not null and new.sent_at is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and not (old.sent_at is null and new.sent_at is not null) then
    return new;
  end if;

  select t.task_name into v_name from public.tasks t where t.id = new.task_id;
  for v_recipient in
    select distinct (m.match)[1]::uuid
    from pg_catalog.regexp_matches(
      coalesce(new.body_text, '') || ' ' || coalesce(new.body_html, ''),
      '@\[user:([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12})',
      'g'
    ) as m(match)
  loop
    if public.can_view_task_for_user(new.task_id, v_recipient) then
      perform public.record_inbox_item(
        new.workspace_id,
        v_recipient,
        new.author_id,
        'mention',
        'Mention: ' || coalesce(v_name, 'Task'),
        new.task_id,
        new.id
      );
    end if;
  end loop;
  return new;
exception
  when others then
    return new;
end;
$$;

drop trigger if exists comments_notify_mentions on public.comments;
create trigger comments_notify_mentions
  after insert or update of sent_at on public.comments
  for each row execute function public.notify_comment_mentions();

create or replace function public.notify_comment_reply()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent_author uuid;
  v_name text;
begin
  if new.parent_comment_id is null then
    return new;
  end if;
  if new.scheduled_send_at is not null and new.sent_at is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and not (old.sent_at is null and new.sent_at is not null) then
    return new;
  end if;

  select c.author_id into v_parent_author
  from public.comments c
  where c.id = new.parent_comment_id;

  if v_parent_author is null or not public.can_view_task_for_user(new.task_id, v_parent_author) then
    return new;
  end if;

  select t.task_name into v_name from public.tasks t where t.id = new.task_id;
  perform public.record_inbox_item(
    new.workspace_id,
    v_parent_author,
    new.author_id,
    'reply',
    'Reply: ' || coalesce(v_name, 'Task'),
    new.task_id,
    new.id
  );
  return new;
end;
$$;

drop trigger if exists comments_notify_reply on public.comments;
create trigger comments_notify_reply
  after insert or update of sent_at on public.comments
  for each row execute function public.notify_comment_reply();

-- Goal target sync: also decrement when task is reopened
create or replace function public.sync_goal_targets_from_task()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    update public.goal_targets gt
      set current_value = gt.target_value
      where gt.task_id = new.id
        and gt.kind in ('task', 'milestone');
  elsif tg_op = 'UPDATE' and old.status = 'completed' and new.status is distinct from 'completed' then
    update public.goal_targets gt
      set current_value = 0
      where gt.task_id = new.id
        and gt.kind in ('task', 'milestone');
  end if;
  return new;
end;
$$;

-- Webhook delivery trigger: skip no-op status updates
create or replace function public.queue_webhook_delivery()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_hook public.webhooks%rowtype;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;
  v_ws := public.task_workspace_id(new.id);
  if v_ws is null then
    return new;
  end if;
  for v_hook in
    select * from public.webhooks w
    where w.workspace_id = v_ws
      and (
        (tg_op = 'INSERT' and w.event_kind = 'task.created')
        or (tg_op = 'UPDATE' and w.event_kind = 'task.status')
      )
  loop
    insert into public.webhook_deliveries (webhook_id, task_id, status, detail)
    values (v_hook.id, new.id, 'pending', 'Queued');
  end loop;
  return new;
end;
$$;

-- S-03: Hardened rich-text sanitizer (word-bounded tags, slash-attributes, unquoted & entity protocols)
create or replace function public.sanitize_rich_text(p_html text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := coalesce(p_html, '');
  v_prev text;
  i integer := 0;
begin
  -- Iteratively strip dangerous tag pairs and stray tags with strict word boundaries
  loop
    v_prev := v;
    i := i + 1;
    exit when i > 10;
    v := pg_catalog.regexp_replace(
      v,
      '<\s*(script|style|iframe|object|embed|svg|link|meta|form|math)\M[^>]*>.*?<\s*/\s*\1\s*>',
      '',
      'gis'
    );
    v := pg_catalog.regexp_replace(
      v,
      '<\s*/?\s*(script|style|iframe|object|embed|svg|link|meta|form|math)\M[^>]*>',
      '',
      'gi'
    );
    exit when v = v_prev;
  end loop;

  -- Strip event handler attributes even when separated by '/' instead of whitespace
  v := pg_catalog.regexp_replace(
    v,
    '([\s/])on[a-zA-Z0-9_-]+\s*=\s*("[^"]*"|''[^'']*''|[^\s>]+)',
    '\1',
    'gi'
  );
  -- Strip dangerous attribute names (srcdoc, formaction, xlink:href)
  v := pg_catalog.regexp_replace(
    v,
    '([\s/])(srcdoc|formaction|xlink:href)\s*=\s*("[^"]*"|''[^'']*''|[^\s>]+)',
    '\1',
    'gi'
  );
  -- Strip javascript:, vbscript:, data: URIs (quoted, unquoted, or entity-prefixed)
  v := pg_catalog.regexp_replace(
    v,
    '([\s/])(href|src)\s*=\s*("[^"]*?(javascript|vbscript|data|&#[xX]?0*(106|74|6[aA]|4[aA]))[^"]*"|''[^'']*?(javascript|vbscript|data|&#[xX]?0*(106|74|6[aA]|4[aA]))[^'']*''|[^\s>]*?(javascript|vbscript|data)\s*:[^\s>]*)',
    '\1',
    'gi'
  );
  return v;
end;
$$;

-- Revoke whiteboard trigger helper from clients if exposed
do $$
begin
  if to_regprocedure('public.sanitize_whiteboard_item()') is not null then
    revoke all on function public.sanitize_whiteboard_item() from public, anon, authenticated;
  end if;
end $$;

-- ---------------------------------------------------------------
-- 4. Atomic Reorder RPC (S-07) & Missing updated_at Triggers + Indexes
-- ---------------------------------------------------------------
create or replace function public.reorder_entities(
  p_entity_type text,
  p_workspace_id uuid,
  p_ordered_ids uuid[]
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_idx integer := 0;
begin
  if auth.uid() is null or p_workspace_id is null or p_ordered_ids is null then
    return false;
  end if;
  if not public.can_write_workspace(p_workspace_id) then
    raise exception 'Permission denied';
  end if;

  foreach v_id in array p_ordered_ids loop
    if p_entity_type = 'spaces' then
      update public.spaces set position = v_idx
      where id = v_id and workspace_id = p_workspace_id;
    elsif p_entity_type = 'folders' then
      update public.folders f set position = v_idx
      from public.spaces s
      where f.id = v_id and s.id = f.space_id and s.workspace_id = p_workspace_id;
    elsif p_entity_type = 'lists' then
      update public.lists l set position = v_idx
      from public.spaces s
      where l.id = v_id and s.id = l.space_id and s.workspace_id = p_workspace_id;
    elsif p_entity_type = 'tasks' then
      update public.tasks t set position = v_idx
      from public.lists l
      join public.spaces s on s.id = l.space_id
      where t.id = v_id and l.id = t.list_id and s.workspace_id = p_workspace_id;
    elsif p_entity_type = 'custom_fields' then
      update public.custom_field_definitions set position = v_idx
      where id = v_id and workspace_id = p_workspace_id;
    elsif p_entity_type = 'dashboard_widgets' then
      update public.dashboard_widgets w set position = v_idx
      from public.dashboards d
      where w.id = v_id and d.id = w.dashboard_id and d.workspace_id = p_workspace_id;
    else
      raise exception 'Unsupported entity type: %', p_entity_type;
    end if;
    v_idx := v_idx + 1;
  end loop;
  return true;
end;
$$;

revoke all on function public.reorder_entities(text, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.reorder_entities(text, uuid, uuid[]) to authenticated;

-- Missing set_updated_at triggers on tables that have updated_at
do $upd$
declare
  v_t text;
  v_tables text[] := array[
    'custom_field_values', 'notepads', 'doc_synced_blocks',
    'sheets', 'sheet_cells', 'dashboards', 'mind_maps', 'space_clickapps'
  ];
begin
  foreach v_t in array v_tables loop
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = v_t and column_name = 'updated_at'
    ) then
      execute format('drop trigger if exists %I on public.%I', v_t || '_set_updated_at', v_t);
      execute format(
        'create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
        v_t || '_set_updated_at', v_t
      );
    end if;
  end loop;
end
$upd$;

-- Composite performance indexes
create index if not exists tasks_list_position_idx on public.tasks (list_id, position) where deleted_at is null;
create index if not exists tasks_list_status_idx on public.tasks (list_id, status) where deleted_at is null;
create index if not exists tasks_updated_at_idx on public.tasks (updated_at desc) where deleted_at is null;
create index if not exists inbox_items_recipient_ws_idx on public.inbox_items (recipient_id, workspace_id, created_at desc);
create index if not exists chat_messages_channel_created_idx on public.chat_messages (channel_id, created_at desc);
