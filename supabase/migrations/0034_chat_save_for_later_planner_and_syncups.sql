-- 0034_chat_save_for_later_planner_and_syncups.sql
-- Phase 4 schema & RLS:
--   1. chat_saved_items (strict user-owned Save-for-Later wired into Inbox Later)
--   2. chat_messages.edited_at / deleted_at + chat_channels.space_id + dispatch_due_scheduled_messages() RPC
--   3. planner_timeblocks (strict user-owned timeblocks with task/doc link, timezone, focus-block flag)
--   4. meetings SyncUps expansion (status, host_id, participants, recording_path, transcript, ai_summary, room_code)
--   5. clips upgrades (mode, share_token, DELETE policy) + clip_comments (timestamped comments)
--   6. Realtime publication + REPLICA IDENTITY FULL
--   No USING (true) / WITH CHECK (true).

-- ---------------------------------------------------------------
-- 1. Chat upgrades: space_id, edited_at, deleted_at, chat_saved_items
-- ---------------------------------------------------------------
alter table public.chat_channels
  add column if not exists space_id uuid references public.spaces(id) on delete set null;

alter table public.chat_messages
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz;

create table if not exists public.chat_saved_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  channel_id uuid not null references public.chat_channels(id) on delete cascade,
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  note text not null default '',
  created_at timestamptz not null default now(),
  constraint chat_saved_items_unique unique (user_id, message_id),
  constraint chat_saved_items_note_length check (char_length(note) <= 500)
);

create index if not exists chat_saved_items_user_ws_idx
  on public.chat_saved_items (workspace_id, user_id, created_at desc);

create or replace function public.prepare_chat_saved_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_msg_channel uuid;
  v_ch_ws uuid;
begin
  if new.user_id is null and auth.uid() is not null then
    new.user_id := auth.uid();
  end if;

  select m.channel_id, c.workspace_id
  into v_msg_channel, v_ch_ws
  from public.chat_messages m
  join public.chat_channels c on c.id = m.channel_id
  where m.id = new.message_id;

  if v_msg_channel is null or v_ch_ws is null then
    raise exception 'Referenced chat message does not exist';
  end if;

  if v_ch_ws is distinct from new.workspace_id then
    raise exception 'Saved chat item belongs to a different workspace';
  end if;

  new.channel_id := v_msg_channel;
  return new;
end;
$$;

revoke all on function public.prepare_chat_saved_item() from public, anon, authenticated;

drop trigger if exists chat_saved_items_prepare on public.chat_saved_items;
create trigger chat_saved_items_prepare
  before insert or update on public.chat_saved_items
  for each row execute function public.prepare_chat_saved_item();

alter table public.chat_saved_items enable row level security;

drop policy if exists chat_saved_items_select on public.chat_saved_items;
create policy chat_saved_items_select on public.chat_saved_items
  for select to authenticated
  using (
    user_id = auth.uid()
    and public.is_workspace_member(workspace_id)
    and public.chat_can_read(channel_id)
  );

drop policy if exists chat_saved_items_insert on public.chat_saved_items;
create policy chat_saved_items_insert on public.chat_saved_items
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.is_workspace_member(workspace_id)
    and public.chat_can_read(channel_id)
  );

drop policy if exists chat_saved_items_delete on public.chat_saved_items;
create policy chat_saved_items_delete on public.chat_saved_items
  for delete to authenticated
  using (
    user_id = auth.uid()
    and public.is_workspace_member(workspace_id)
  );

revoke all on table public.chat_saved_items from anon, authenticated;
grant select, insert, delete on table public.chat_saved_items to authenticated;

-- Scheduled chat messages dispatch RPC
create or replace function public.dispatch_due_scheduled_messages(p_workspace_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer := 0;
begin
  if auth.uid() is null then
    return 0;
  end if;

  with due as (
    select m.id
    from public.chat_messages m
    join public.chat_channels c on c.id = m.channel_id
    where m.scheduled_at is not null
      and m.scheduled_at <= now()
      and m.sent_at is null
      and m.deleted_at is null
      and c.workspace_id in (select public.current_workspace_ids())
      and (p_workspace_id is null or c.workspace_id = p_workspace_id)
      and public.chat_can_read(m.channel_id)
  )
  update public.chat_messages m
  set sent_at = now(),
      is_draft = false,
      scheduled_at = null,
      updated_at = now()
  from due
  where m.id = due.id;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.dispatch_due_scheduled_messages(uuid) from public, anon;
grant execute on function public.dispatch_due_scheduled_messages(uuid) to authenticated;

-- ---------------------------------------------------------------
-- 2. Personal Planner Timeblocks (strictly private to owning user)
-- ---------------------------------------------------------------
create table if not exists public.planner_timeblocks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  task_id uuid references public.tasks(id) on delete set null,
  doc_id uuid references public.docs(id) on delete set null,
  timezone text not null default 'UTC',
  is_focus boolean not null default false,
  color text not null default '#5F55EE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint planner_timeblocks_title_length check (char_length(btrim(title)) between 1 and 200),
  constraint planner_timeblocks_range check (ends_at > starts_at),
  constraint planner_timeblocks_tz_length check (char_length(timezone) between 1 and 80)
);

create index if not exists planner_timeblocks_user_range_idx
  on public.planner_timeblocks (workspace_id, user_id, starts_at);

drop trigger if exists planner_timeblocks_set_updated_at on public.planner_timeblocks;
create trigger planner_timeblocks_set_updated_at
  before update on public.planner_timeblocks
  for each row execute function public.set_updated_at();

alter table public.planner_timeblocks enable row level security;

drop policy if exists planner_timeblocks_select on public.planner_timeblocks;
create policy planner_timeblocks_select on public.planner_timeblocks
  for select to authenticated
  using (
    user_id = auth.uid()
    and public.is_workspace_member(workspace_id)
  );

drop policy if exists planner_timeblocks_insert on public.planner_timeblocks;
create policy planner_timeblocks_insert on public.planner_timeblocks
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.can_write_workspace(workspace_id)
    and (task_id is null or public.can_view_task(task_id))
  );

drop policy if exists planner_timeblocks_update on public.planner_timeblocks;
create policy planner_timeblocks_update on public.planner_timeblocks
  for update to authenticated
  using (
    user_id = auth.uid()
    and public.can_write_workspace(workspace_id)
  )
  with check (
    user_id = auth.uid()
    and public.can_write_workspace(workspace_id)
    and (task_id is null or public.can_view_task(task_id))
  );

drop policy if exists planner_timeblocks_delete on public.planner_timeblocks;
create policy planner_timeblocks_delete on public.planner_timeblocks
  for delete to authenticated
  using (
    user_id = auth.uid()
    and public.can_write_workspace(workspace_id)
  );

revoke all on table public.planner_timeblocks from anon, authenticated;
grant select, insert, update, delete on table public.planner_timeblocks to authenticated;

-- ---------------------------------------------------------------
-- 3. Meetings / SyncUps Expansion
-- ---------------------------------------------------------------
alter table public.meetings
  add column if not exists status text not null default 'scheduled',
  add column if not exists host_id uuid references auth.users(id) on delete set null,
  add column if not exists participants uuid[] not null default '{}',
  add column if not exists recording_path text,
  add column if not exists transcript text not null default '',
  add column if not exists ai_summary text not null default '',
  add column if not exists room_code text,
  add column if not exists updated_at timestamptz not null default now();

alter table public.meetings drop constraint if exists meetings_status_check;
alter table public.meetings
  add constraint meetings_status_check check (status in ('scheduled', 'live', 'ended'));

update public.meetings
set host_id = created_by
where host_id is null;

update public.meetings
set room_code = substr(replace(id::text, '-', ''), 1, 10)
where room_code is null;

drop trigger if exists meetings_set_updated_at on public.meetings;
create trigger meetings_set_updated_at
  before update on public.meetings
  for each row execute function public.set_updated_at();

drop policy if exists meetings_update on public.meetings;
create policy meetings_update on public.meetings
  for update to authenticated
  using (public.can_write_workspace(workspace_id))
  with check (public.can_write_workspace(workspace_id));

grant update on table public.meetings to authenticated;

-- ---------------------------------------------------------------
-- 4. Clips Upgrades & Timestamped Clip Comments
-- ---------------------------------------------------------------
alter table public.clips
  add column if not exists mode text not null default 'screen',
  add column if not exists share_token uuid not null default gen_random_uuid();

alter table public.clips drop constraint if exists clips_mode_check;
alter table public.clips
  add constraint clips_mode_check check (mode in ('screen', 'webcam', 'voice'));

drop policy if exists clips_delete on public.clips;
create policy clips_delete on public.clips
  for delete to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and (created_by = auth.uid() or public.is_workspace_admin(workspace_id))
  );

grant delete on table public.clips to authenticated;

create table if not exists public.clip_comments (
  id uuid primary key default gen_random_uuid(),
  clip_id uuid not null references public.clips(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  timestamp_seconds integer not null default 0,
  body text not null,
  created_at timestamptz not null default now(),
  constraint clip_comments_ts_check check (timestamp_seconds >= 0),
  constraint clip_comments_body_length check (char_length(btrim(body)) between 1 and 2000)
);

create index if not exists clip_comments_clip_idx
  on public.clip_comments (clip_id, timestamp_seconds asc, created_at asc);

alter table public.clip_comments enable row level security;

drop policy if exists clip_comments_select on public.clip_comments;
create policy clip_comments_select on public.clip_comments
  for select to authenticated
  using (public.is_workspace_member(workspace_id));

drop policy if exists clip_comments_insert on public.clip_comments;
create policy clip_comments_insert on public.clip_comments
  for insert to authenticated
  with check (
    author_id = auth.uid()
    and public.can_write_workspace(workspace_id)
  );

drop policy if exists clip_comments_delete on public.clip_comments;
create policy clip_comments_delete on public.clip_comments
  for delete to authenticated
  using (
    public.can_write_workspace(workspace_id)
    and (author_id = auth.uid() or public.is_workspace_admin(workspace_id))
  );

revoke all on table public.clip_comments from anon, authenticated;
grant select, insert, delete on table public.clip_comments to authenticated;

-- ---------------------------------------------------------------
-- 5. Realtime publication & REPLICA IDENTITY FULL
-- ---------------------------------------------------------------
do $rt$
declare
  v_table text;
  v_tables text[] := array[
    'chat_saved_items',
    'planner_timeblocks',
    'meetings',
    'clip_comments',
    'sheet_cells',
    'chat_messages',
    'chat_reactions'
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
