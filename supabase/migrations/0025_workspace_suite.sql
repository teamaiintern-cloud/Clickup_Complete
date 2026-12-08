-- 0025_workspace_suite.sql
-- Chat, time, sprints, goals, dashboards, forms, automations, templates,
-- admin tokens, clips, mind maps, ClickApps, milestones, and the task tray.
-- Additive only. Every new table has RLS. No USING (true) / WITH CHECK (true).

alter table public.workspaces drop constraint if exists workspaces_plan_check;
alter table public.workspaces
  add constraint workspaces_plan_check
  check (plan in ('free', 'core', 'unlimited', 'business', 'enterprise'));

alter table public.tasks
  add column if not exists task_type text not null default 'task';
alter table public.tasks drop constraint if exists tasks_task_type_check;
alter table public.tasks
  add constraint tasks_task_type_check
  check (task_type in ('task', 'milestone'));

-- ---------------------------------------------------------------
-- Chat
-- ---------------------------------------------------------------
create table if not exists public.chat_channels (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  name text not null,
  kind text not null default 'public',
  visibility text not null default 'public',
  topic text not null default '',
  list_id uuid references public.lists(id) on delete set null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chat_channels_name_length check (char_length(btrim(name)) between 1 and 120),
  constraint chat_channels_kind_check check (kind in ('public', 'private', 'list', 'dm', 'group')),
  constraint chat_channels_visibility_check check (visibility in ('public', 'private')),
  constraint chat_channels_topic_length check (char_length(topic) <= 280)
);

create table if not exists public.chat_members (
  channel_id uuid not null references public.chat_channels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);

create table if not exists public.chat_exclusions (
  channel_id uuid not null references public.chat_channels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.chat_channels(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null default '',
  kind text not null default 'text',
  parent_id uuid references public.chat_messages(id) on delete cascade,
  quote_message_id uuid references public.chat_messages(id) on delete set null,
  forward_message_id uuid references public.chat_messages(id) on delete set null,
  attachment_path text,
  attachment_name text,
  mention_ids uuid[] not null default '{}',
  is_pinned boolean not null default false,
  is_draft boolean not null default false,
  scheduled_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chat_messages_kind_check check (kind in ('text', 'code')),
  constraint chat_messages_body_length check (char_length(body) <= 8000),
  constraint chat_messages_attachment_name_length check (attachment_name is null or char_length(attachment_name) <= 200)
);

create table if not exists public.chat_reactions (
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji),
  constraint chat_reactions_emoji_length check (char_length(emoji) between 1 and 16)
);

create table if not exists public.chat_reads (
  channel_id uuid not null references public.chat_channels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);

create table if not exists public.meetings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  channel_id uuid references public.chat_channels(id) on delete set null,
  created_by uuid not null references auth.users(id) on delete cascade,
  title text not null,
  starts_at timestamptz,
  created_at timestamptz not null default now(),
  constraint meetings_title_length check (char_length(btrim(title)) between 1 and 200)
);

create index if not exists chat_channels_workspace_idx on public.chat_channels (workspace_id, updated_at desc);
create index if not exists chat_messages_channel_idx on public.chat_messages (channel_id, created_at);

drop trigger if exists chat_channels_set_updated_at on public.chat_channels;
create trigger chat_channels_set_updated_at
  before update on public.chat_channels
  for each row execute function public.set_updated_at();

drop trigger if exists chat_messages_set_updated_at on public.chat_messages;
create trigger chat_messages_set_updated_at
  before update on public.chat_messages
  for each row execute function public.set_updated_at();

create or replace function public.chat_can_read(p_channel_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.chat_channels%rowtype;
begin
  if auth.uid() is null or p_channel_id is null then
    return false;
  end if;
  select * into v from public.chat_channels c where c.id = p_channel_id;
  if v.id is null then
    return false;
  end if;
  if v.workspace_id not in (select public.current_workspace_ids()) then
    return false;
  end if;
  if exists (
    select 1 from public.chat_exclusions e
    where e.channel_id = v.id and e.user_id = auth.uid()
  ) then
    return false;
  end if;
  if v.visibility = 'public' then
    return true;
  end if;
  if v.created_by = auth.uid() then
    return true;
  end if;
  return exists (
    select 1 from public.chat_members m
    where m.channel_id = v.id and m.user_id = auth.uid()
  );
end;
$$;

create or replace function public.chat_can_post(p_channel_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_workspace uuid;
  v_archived timestamptz;
begin
  if not public.chat_can_read(p_channel_id) then
    return false;
  end if;
  select c.workspace_id, c.archived_at into v_workspace, v_archived
  from public.chat_channels c where c.id = p_channel_id;
  if v_archived is not null then
    return false;
  end if;
  return public.can_write_workspace(v_workspace);
end;
$$;

create or replace function public.chat_can_manage(p_channel_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.chat_channels%rowtype;
begin
  if auth.uid() is null then
    return false;
  end if;
  select * into v from public.chat_channels c where c.id = p_channel_id;
  if v.id is null then
    return false;
  end if;
  if exists (
    select 1 from public.chat_exclusions e
    where e.channel_id = v.id and e.user_id = auth.uid()
  ) then
    return false;
  end if;
  if v.workspace_id not in (select public.current_workspace_ids()) then
    return false;
  end if;
  return v.created_by = auth.uid() or public.is_workspace_admin(v.workspace_id);
end;
$$;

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
  if p_workspace_id not in (select public.current_workspace_ids()) then
    return;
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

revoke all on function public.notify_chat_mention(uuid, uuid, text) from public, anon;
grant execute on function public.notify_chat_mention(uuid, uuid, text) to authenticated;

revoke all on function public.chat_can_read(uuid) from public, anon;
revoke all on function public.chat_can_post(uuid) from public, anon;
revoke all on function public.chat_can_manage(uuid) from public, anon;
grant execute on function public.chat_can_read(uuid) to authenticated;
grant execute on function public.chat_can_post(uuid) to authenticated;
grant execute on function public.chat_can_manage(uuid) to authenticated;

alter table public.chat_channels enable row level security;
alter table public.chat_members enable row level security;
alter table public.chat_exclusions enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_reactions enable row level security;
alter table public.chat_reads enable row level security;
alter table public.meetings enable row level security;

drop policy if exists chat_channels_select on public.chat_channels;
create policy chat_channels_select on public.chat_channels
  for select to authenticated
  using (public.chat_can_read(id));

drop policy if exists chat_channels_insert on public.chat_channels;
create policy chat_channels_insert on public.chat_channels
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );

drop policy if exists chat_channels_update on public.chat_channels;
create policy chat_channels_update on public.chat_channels
  for update to authenticated
  using (public.chat_can_manage(id))
  with check (public.chat_can_manage(id));

drop policy if exists chat_channels_delete on public.chat_channels;
create policy chat_channels_delete on public.chat_channels
  for delete to authenticated
  using (public.chat_can_manage(id));

drop policy if exists chat_members_select on public.chat_members;
create policy chat_members_select on public.chat_members
  for select to authenticated
  using (public.chat_can_read(channel_id) or user_id = auth.uid());

drop policy if exists chat_members_insert on public.chat_members;
create policy chat_members_insert on public.chat_members
  for insert to authenticated
  with check (public.chat_can_manage(channel_id));

drop policy if exists chat_members_delete on public.chat_members;
create policy chat_members_delete on public.chat_members
  for delete to authenticated
  using (public.chat_can_manage(channel_id) or user_id = auth.uid());

drop policy if exists chat_exclusions_select on public.chat_exclusions;
create policy chat_exclusions_select on public.chat_exclusions
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.chat_can_manage(channel_id)
  );

drop policy if exists chat_exclusions_insert on public.chat_exclusions;
create policy chat_exclusions_insert on public.chat_exclusions
  for insert to authenticated
  with check (public.chat_can_manage(channel_id));

drop policy if exists chat_exclusions_delete on public.chat_exclusions;
create policy chat_exclusions_delete on public.chat_exclusions
  for delete to authenticated
  using (public.chat_can_manage(channel_id));

drop policy if exists chat_messages_select on public.chat_messages;
create policy chat_messages_select on public.chat_messages
  for select to authenticated
  using (
    public.chat_can_read(channel_id)
    and (is_draft = false or author_id = auth.uid())
    and (scheduled_at is null or scheduled_at <= now() or author_id = auth.uid())
  );

drop policy if exists chat_messages_insert on public.chat_messages;
create policy chat_messages_insert on public.chat_messages
  for insert to authenticated
  with check (
    author_id = auth.uid()
    and public.chat_can_post(channel_id)
  );

drop policy if exists chat_messages_update on public.chat_messages;
create policy chat_messages_update on public.chat_messages
  for update to authenticated
  using (author_id = auth.uid() and public.chat_can_post(channel_id))
  with check (author_id = auth.uid() and public.chat_can_post(channel_id));

drop policy if exists chat_messages_delete on public.chat_messages;
create policy chat_messages_delete on public.chat_messages
  for delete to authenticated
  using (
    public.chat_can_read(channel_id)
    and (author_id = auth.uid() or public.chat_can_manage(channel_id))
  );

drop policy if exists chat_reactions_select on public.chat_reactions;
create policy chat_reactions_select on public.chat_reactions
  for select to authenticated
  using (
    exists (
      select 1 from public.chat_messages m
      where m.id = message_id and public.chat_can_read(m.channel_id)
    )
  );

drop policy if exists chat_reactions_insert on public.chat_reactions;
create policy chat_reactions_insert on public.chat_reactions
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.chat_messages m
      where m.id = message_id and public.chat_can_post(m.channel_id)
    )
  );

drop policy if exists chat_reactions_delete on public.chat_reactions;
create policy chat_reactions_delete on public.chat_reactions
  for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists chat_reads_select on public.chat_reads;
create policy chat_reads_select on public.chat_reads
  for select to authenticated
  using (user_id = auth.uid() and public.chat_can_read(channel_id));

drop policy if exists chat_reads_insert on public.chat_reads;
create policy chat_reads_insert on public.chat_reads
  for insert to authenticated
  with check (user_id = auth.uid() and public.chat_can_read(channel_id));

drop policy if exists chat_reads_update on public.chat_reads;
create policy chat_reads_update on public.chat_reads
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.chat_can_read(channel_id));

drop policy if exists meetings_select on public.meetings;
create policy meetings_select on public.meetings
  for select to authenticated
  using (workspace_id in (select public.current_workspace_ids()));

drop policy if exists meetings_insert on public.meetings;
create policy meetings_insert on public.meetings
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );

drop policy if exists meetings_update on public.meetings;
create policy meetings_update on public.meetings
  for update to authenticated
  using (public.can_write_workspace(workspace_id) and (created_by = auth.uid() or public.is_workspace_admin(workspace_id)))
  with check (public.can_write_workspace(workspace_id));

drop policy if exists meetings_delete on public.meetings;
create policy meetings_delete on public.meetings
  for delete to authenticated
  using (created_by = auth.uid() or public.is_workspace_admin(workspace_id));

-- ---------------------------------------------------------------
-- Time, sprints, goals
-- ---------------------------------------------------------------
create table if not exists public.time_entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete set null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  billable boolean not null default false,
  notes text not null default '',
  tags text[] not null default '{}',
  manual boolean not null default false,
  status text not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint time_entries_status_check check (status in ('draft', 'submitted', 'approved', 'rejected')),
  constraint time_entries_notes_length check (char_length(notes) <= 2000),
  constraint time_entries_range_check check (ended_at is null or ended_at >= started_at)
);

create unique index if not exists time_entries_one_open
  on public.time_entries (user_id)
  where ended_at is null;

create table if not exists public.sprint_folders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  space_id uuid references public.spaces(id) on delete set null,
  name text not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint sprint_folders_name_length check (char_length(btrim(name)) between 1 and 160)
);

create table if not exists public.sprints (
  id uuid primary key default gen_random_uuid(),
  folder_id uuid not null references public.sprint_folders(id) on delete cascade,
  name text not null,
  starts_on date,
  ends_on date,
  created_at timestamptz not null default now(),
  constraint sprints_name_length check (char_length(btrim(name)) between 1 and 160)
);

create table if not exists public.sprint_tasks (
  sprint_id uuid not null references public.sprints(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  points integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (sprint_id, task_id),
  constraint sprint_tasks_points_check check (points >= 0 and points <= 1000)
);

create table if not exists public.goal_folders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint goal_folders_name_length check (char_length(btrim(name)) between 1 and 160)
);

create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  folder_id uuid references public.goal_folders(id) on delete set null,
  owner_id uuid references auth.users(id) on delete set null,
  name text not null,
  deadline timestamptz,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint goals_name_length check (char_length(btrim(name)) between 1 and 200)
);

create table if not exists public.goal_targets (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.goals(id) on delete cascade,
  kind text not null,
  label text not null default '',
  target_value numeric not null default 1,
  current_value numeric not null default 0,
  task_id uuid references public.tasks(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint goal_targets_kind_check check (kind in ('number', 'currency', 'boolean', 'task', 'milestone')),
  constraint goal_targets_label_length check (char_length(label) <= 200)
);

create index if not exists time_entries_user_idx on public.time_entries (workspace_id, user_id, started_at desc);
create index if not exists goal_targets_task_idx on public.goal_targets (task_id);

drop trigger if exists time_entries_set_updated_at on public.time_entries;
create trigger time_entries_set_updated_at
  before update on public.time_entries
  for each row execute function public.set_updated_at();

drop trigger if exists goals_set_updated_at on public.goals;
create trigger goals_set_updated_at
  before update on public.goals
  for each row execute function public.set_updated_at();

create or replace function public.protect_approved_time()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'approved' and not public.is_workspace_admin(old.workspace_id) then
    raise exception 'Approved time entries cannot be edited';
  end if;
  if new.status = 'approved' and not public.is_workspace_admin(new.workspace_id) then
    raise exception 'Only an admin can approve time';
  end if;
  if new.status = 'rejected' and old.status is distinct from 'rejected' and not public.is_workspace_admin(new.workspace_id) then
    raise exception 'Only an admin can reject time';
  end if;
  return new;
end;
$$;

drop trigger if exists time_entries_protect_approved on public.time_entries;
create trigger time_entries_protect_approved
  before update on public.time_entries
  for each row execute function public.protect_approved_time();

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
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_sync_goal_targets on public.tasks;
create trigger tasks_sync_goal_targets
  after insert or update of status on public.tasks
  for each row execute function public.sync_goal_targets_from_task();

alter table public.time_entries enable row level security;
alter table public.sprint_folders enable row level security;
alter table public.sprints enable row level security;
alter table public.sprint_tasks enable row level security;
alter table public.goal_folders enable row level security;
alter table public.goals enable row level security;
alter table public.goal_targets enable row level security;

drop policy if exists time_entries_select on public.time_entries;
create policy time_entries_select on public.time_entries
  for select to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (user_id = auth.uid() or public.is_workspace_admin(workspace_id))
  );

drop policy if exists time_entries_insert on public.time_entries;
create policy time_entries_insert on public.time_entries
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
    and status in ('draft', 'submitted')
  );

drop policy if exists time_entries_update on public.time_entries;
create policy time_entries_update on public.time_entries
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
      or (
        user_id = auth.uid()
        and status <> 'approved'
        and public.can_write_workspace(workspace_id)
      )
    )
  );

drop policy if exists time_entries_delete on public.time_entries;
create policy time_entries_delete on public.time_entries
  for delete to authenticated
  using (
    public.is_workspace_admin(workspace_id)
    or (user_id = auth.uid() and status <> 'approved' and public.can_write_workspace(workspace_id))
  );

drop policy if exists sprint_folders_all on public.sprint_folders;
create policy sprint_folders_select on public.sprint_folders
  for select to authenticated
  using (workspace_id in (select public.current_workspace_ids()));
drop policy if exists sprint_folders_insert on public.sprint_folders;
create policy sprint_folders_insert on public.sprint_folders
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );
drop policy if exists sprint_folders_update on public.sprint_folders;
create policy sprint_folders_update on public.sprint_folders
  for update to authenticated
  using (public.can_write_workspace(workspace_id))
  with check (public.can_write_workspace(workspace_id));
drop policy if exists sprint_folders_delete on public.sprint_folders;
create policy sprint_folders_delete on public.sprint_folders
  for delete to authenticated
  using (public.can_write_workspace(workspace_id));

drop policy if exists sprints_select on public.sprints;
create policy sprints_select on public.sprints
  for select to authenticated
  using (
    exists (
      select 1 from public.sprint_folders f
      where f.id = folder_id
        and f.workspace_id in (select public.current_workspace_ids())
    )
  );
drop policy if exists sprints_insert on public.sprints;
create policy sprints_insert on public.sprints
  for insert to authenticated
  with check (
    exists (
      select 1 from public.sprint_folders f
      where f.id = folder_id and public.can_write_workspace(f.workspace_id)
    )
  );
drop policy if exists sprints_update on public.sprints;
create policy sprints_update on public.sprints
  for update to authenticated
  using (
    exists (
      select 1 from public.sprint_folders f
      where f.id = folder_id and public.can_write_workspace(f.workspace_id)
    )
  )
  with check (
    exists (
      select 1 from public.sprint_folders f
      where f.id = folder_id and public.can_write_workspace(f.workspace_id)
    )
  );
drop policy if exists sprints_delete on public.sprints;
create policy sprints_delete on public.sprints
  for delete to authenticated
  using (
    exists (
      select 1 from public.sprint_folders f
      where f.id = folder_id and public.can_write_workspace(f.workspace_id)
    )
  );

drop policy if exists sprint_tasks_select on public.sprint_tasks;
create policy sprint_tasks_select on public.sprint_tasks
  for select to authenticated
  using (
    exists (
      select 1 from public.sprints s
      join public.sprint_folders f on f.id = s.folder_id
      where s.id = sprint_id
        and f.workspace_id in (select public.current_workspace_ids())
    )
  );
drop policy if exists sprint_tasks_insert on public.sprint_tasks;
create policy sprint_tasks_insert on public.sprint_tasks
  for insert to authenticated
  with check (
    exists (
      select 1 from public.sprints s
      join public.sprint_folders f on f.id = s.folder_id
      where s.id = sprint_id and public.can_write_workspace(f.workspace_id)
    )
  );
drop policy if exists sprint_tasks_update on public.sprint_tasks;
create policy sprint_tasks_update on public.sprint_tasks
  for update to authenticated
  using (
    exists (
      select 1 from public.sprints s
      join public.sprint_folders f on f.id = s.folder_id
      where s.id = sprint_id and public.can_write_workspace(f.workspace_id)
    )
  )
  with check (
    exists (
      select 1 from public.sprints s
      join public.sprint_folders f on f.id = s.folder_id
      where s.id = sprint_id and public.can_write_workspace(f.workspace_id)
    )
  );
drop policy if exists sprint_tasks_delete on public.sprint_tasks;
create policy sprint_tasks_delete on public.sprint_tasks
  for delete to authenticated
  using (
    exists (
      select 1 from public.sprints s
      join public.sprint_folders f on f.id = s.folder_id
      where s.id = sprint_id and public.can_write_workspace(f.workspace_id)
    )
  );

drop policy if exists goal_folders_select on public.goal_folders;
create policy goal_folders_select on public.goal_folders
  for select to authenticated
  using (workspace_id in (select public.current_workspace_ids()));
drop policy if exists goal_folders_insert on public.goal_folders;
create policy goal_folders_insert on public.goal_folders
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );
drop policy if exists goal_folders_update on public.goal_folders;
create policy goal_folders_update on public.goal_folders
  for update to authenticated
  using (public.can_write_workspace(workspace_id))
  with check (public.can_write_workspace(workspace_id));
drop policy if exists goal_folders_delete on public.goal_folders;
create policy goal_folders_delete on public.goal_folders
  for delete to authenticated
  using (public.can_write_workspace(workspace_id));

drop policy if exists goals_select on public.goals;
create policy goals_select on public.goals
  for select to authenticated
  using (workspace_id in (select public.current_workspace_ids()));
drop policy if exists goals_insert on public.goals;
create policy goals_insert on public.goals
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );
drop policy if exists goals_update on public.goals;
create policy goals_update on public.goals
  for update to authenticated
  using (public.can_write_workspace(workspace_id))
  with check (public.can_write_workspace(workspace_id));
drop policy if exists goals_delete on public.goals;
create policy goals_delete on public.goals
  for delete to authenticated
  using (public.can_write_workspace(workspace_id));

drop policy if exists goal_targets_select on public.goal_targets;
create policy goal_targets_select on public.goal_targets
  for select to authenticated
  using (
    exists (
      select 1 from public.goals g
      where g.id = goal_id
        and g.workspace_id in (select public.current_workspace_ids())
    )
  );
drop policy if exists goal_targets_insert on public.goal_targets;
create policy goal_targets_insert on public.goal_targets
  for insert to authenticated
  with check (
    exists (
      select 1 from public.goals g
      where g.id = goal_id and public.can_write_workspace(g.workspace_id)
    )
  );
drop policy if exists goal_targets_update on public.goal_targets;
create policy goal_targets_update on public.goal_targets
  for update to authenticated
  using (
    exists (
      select 1 from public.goals g
      where g.id = goal_id and public.can_write_workspace(g.workspace_id)
    )
  )
  with check (
    exists (
      select 1 from public.goals g
      where g.id = goal_id and public.can_write_workspace(g.workspace_id)
    )
  );
drop policy if exists goal_targets_delete on public.goal_targets;
create policy goal_targets_delete on public.goal_targets
  for delete to authenticated
  using (
    exists (
      select 1 from public.goals g
      where g.id = goal_id and public.can_write_workspace(g.workspace_id)
    )
  );

-- ---------------------------------------------------------------
-- Dashboards, forms, automations, templates
-- ---------------------------------------------------------------
create table if not exists public.dashboards (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  title text not null,
  is_private boolean not null default false,
  filter_status text not null default '',
  filter_assignee uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint dashboards_title_length check (char_length(btrim(title)) between 1 and 160)
);

create table if not exists public.dashboard_widgets (
  id uuid primary key default gen_random_uuid(),
  dashboard_id uuid not null references public.dashboards(id) on delete cascade,
  kind text not null,
  title text not null default '',
  position integer not null default 0,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint dashboard_widgets_kind_check check (
    kind in (
      'bar', 'line', 'pie', 'calculation', 'task_list', 'assignee',
      'priority', 'status', 'tag', 'burndown', 'velocity', 'tracked_time'
    )
  )
);

create table if not exists public.forms (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  list_id uuid not null references public.lists(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  title text not null,
  public_token uuid not null unique default gen_random_uuid(),
  fields jsonb not null default '[]'::jsonb,
  published boolean not null default true,
  created_at timestamptz not null default now(),
  constraint forms_title_length check (char_length(btrim(title)) between 1 and 200)
);

create table if not exists public.automations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  name text not null,
  enabled boolean not null default true,
  trigger_kind text not null,
  conditions jsonb not null default '{}'::jsonb,
  actions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint automations_name_length check (char_length(btrim(name)) between 1 and 160),
  constraint automations_trigger_check check (trigger_kind in ('task_created', 'status_changed'))
);

create table if not exists public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  automation_id uuid not null references public.automations(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.task_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  name text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint task_templates_name_length check (char_length(btrim(name)) between 1 and 160)
);

create table if not exists public.list_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  name text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint list_templates_name_length check (char_length(btrim(name)) between 1 and 160)
);

create or replace function public.dashboard_can_read(p_dashboard_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.dashboards%rowtype;
begin
  select * into v from public.dashboards d where d.id = p_dashboard_id;
  if v.id is null or auth.uid() is null then
    return false;
  end if;
  if v.workspace_id not in (select public.current_workspace_ids()) then
    return false;
  end if;
  if v.is_private and v.created_by <> auth.uid() then
    return false;
  end if;
  return true;
end;
$$;

create or replace function public.dashboard_can_write(p_dashboard_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.dashboards%rowtype;
begin
  if not public.dashboard_can_read(p_dashboard_id) then
    return false;
  end if;
  select * into v from public.dashboards d where d.id = p_dashboard_id;
  return public.can_write_workspace(v.workspace_id)
    and (v.created_by = auth.uid() or public.is_workspace_admin(v.workspace_id) or v.is_private = false);
end;
$$;

revoke all on function public.dashboard_can_read(uuid) from public, anon;
revoke all on function public.dashboard_can_write(uuid) from public, anon;
grant execute on function public.dashboard_can_read(uuid) to authenticated;
grant execute on function public.dashboard_can_write(uuid) to authenticated;

alter table public.dashboards enable row level security;
alter table public.dashboard_widgets enable row level security;
alter table public.forms enable row level security;
alter table public.automations enable row level security;
alter table public.automation_runs enable row level security;
alter table public.task_templates enable row level security;
alter table public.list_templates enable row level security;

drop policy if exists dashboards_select on public.dashboards;
create policy dashboards_select on public.dashboards
  for select to authenticated
  using (public.dashboard_can_read(id));
drop policy if exists dashboards_insert on public.dashboards;
create policy dashboards_insert on public.dashboards
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );
drop policy if exists dashboards_update on public.dashboards;
create policy dashboards_update on public.dashboards
  for update to authenticated
  using (public.dashboard_can_write(id))
  with check (public.dashboard_can_write(id));
drop policy if exists dashboards_delete on public.dashboards;
create policy dashboards_delete on public.dashboards
  for delete to authenticated
  using (created_by = auth.uid() or public.is_workspace_admin(workspace_id));

drop policy if exists dashboard_widgets_select on public.dashboard_widgets;
create policy dashboard_widgets_select on public.dashboard_widgets
  for select to authenticated
  using (public.dashboard_can_read(dashboard_id));
drop policy if exists dashboard_widgets_insert on public.dashboard_widgets;
create policy dashboard_widgets_insert on public.dashboard_widgets
  for insert to authenticated
  with check (public.dashboard_can_write(dashboard_id));
drop policy if exists dashboard_widgets_update on public.dashboard_widgets;
create policy dashboard_widgets_update on public.dashboard_widgets
  for update to authenticated
  using (public.dashboard_can_write(dashboard_id))
  with check (public.dashboard_can_write(dashboard_id));
drop policy if exists dashboard_widgets_delete on public.dashboard_widgets;
create policy dashboard_widgets_delete on public.dashboard_widgets
  for delete to authenticated
  using (public.dashboard_can_write(dashboard_id));

drop policy if exists forms_select on public.forms;
create policy forms_select on public.forms
  for select to authenticated
  using (workspace_id in (select public.current_workspace_ids()));
drop policy if exists forms_insert on public.forms;
create policy forms_insert on public.forms
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );
drop policy if exists forms_update on public.forms;
create policy forms_update on public.forms
  for update to authenticated
  using (public.can_write_workspace(workspace_id))
  with check (public.can_write_workspace(workspace_id));
drop policy if exists forms_delete on public.forms;
create policy forms_delete on public.forms
  for delete to authenticated
  using (public.can_write_workspace(workspace_id));

drop policy if exists automations_select on public.automations;
create policy automations_select on public.automations
  for select to authenticated
  using (workspace_id in (select public.current_workspace_ids()));
drop policy if exists automations_insert on public.automations;
create policy automations_insert on public.automations
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );
drop policy if exists automations_update on public.automations;
create policy automations_update on public.automations
  for update to authenticated
  using (public.can_write_workspace(workspace_id))
  with check (public.can_write_workspace(workspace_id));
drop policy if exists automations_delete on public.automations;
create policy automations_delete on public.automations
  for delete to authenticated
  using (public.can_write_workspace(workspace_id));

drop policy if exists automation_runs_select on public.automation_runs;
create policy automation_runs_select on public.automation_runs
  for select to authenticated
  using (
    exists (
      select 1 from public.automations a
      where a.id = automation_id
        and a.workspace_id in (select public.current_workspace_ids())
    )
  );

drop policy if exists task_templates_select on public.task_templates;
create policy task_templates_select on public.task_templates
  for select to authenticated
  using (workspace_id in (select public.current_workspace_ids()));
drop policy if exists task_templates_insert on public.task_templates;
create policy task_templates_insert on public.task_templates
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );
drop policy if exists task_templates_delete on public.task_templates;
create policy task_templates_delete on public.task_templates
  for delete to authenticated
  using (public.can_write_workspace(workspace_id));

drop policy if exists list_templates_select on public.list_templates;
create policy list_templates_select on public.list_templates
  for select to authenticated
  using (workspace_id in (select public.current_workspace_ids()));
drop policy if exists list_templates_insert on public.list_templates;
create policy list_templates_insert on public.list_templates
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );
drop policy if exists list_templates_delete on public.list_templates;
create policy list_templates_delete on public.list_templates
  for delete to authenticated
  using (public.can_write_workspace(workspace_id));

create or replace function public.run_task_automations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_auto public.automations%rowtype;
  v_action jsonb;
  v_user uuid;
  v_trigger text;
begin
  if coalesce(current_setting('clickup.automation', true), '') = '1' then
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
  perform set_config('clickup.automation', '1', true);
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
         and coalesce(v_action->>'user_id', '') ~ '^[0-9a-fA-F-]{36}$' then
        insert into public.task_assignees (task_id, user_id)
        values (new.id, (v_action->>'user_id')::uuid)
        on conflict (task_id, user_id) do nothing;
      elsif v_action->>'type' = 'inbox'
         and coalesce(v_action->>'user_id', '') ~ '^[0-9a-fA-F-]{36}$' then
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
  return new;
end;
$$;

drop trigger if exists tasks_run_automations on public.tasks;
create trigger tasks_run_automations
  after insert or update of status on public.tasks
  for each row execute function public.run_task_automations();

create or replace function public.submit_public_form(p_token uuid, p_title text, p_details text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_form public.forms%rowtype;
  v_id uuid;
  v_title text;
begin
  if p_token is null then
    raise exception 'Form token is required';
  end if;
  select * into v_form from public.forms f where f.public_token = p_token and f.published;
  if v_form.id is null then
    raise exception 'Form is not available';
  end if;
  v_title := left(btrim(coalesce(p_title, '')), 500);
  if v_title = '' then
    v_title := 'Form submission';
  end if;
  insert into public.tasks (list_id, creator_id, task_name, details, status, priority, position)
  values (
    v_form.list_id,
    v_form.created_by,
    v_title,
    left(coalesce(p_details, ''), 20000),
    'todo',
    '',
    0
  )
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.submit_public_form(uuid, text, text) from public;
grant execute on function public.submit_public_form(uuid, text, text) to anon, authenticated;

create or replace function public.read_public_form(p_token uuid)
returns table (title text, fields jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
  select f.title, f.fields
  from public.forms f
  where f.public_token = p_token and f.published;
end;
$$;

revoke all on function public.read_public_form(uuid) from public;
grant execute on function public.read_public_form(uuid) to anon, authenticated;

-- ---------------------------------------------------------------
-- Admin, API, clips, mind maps, ClickApps, tray
-- ---------------------------------------------------------------
create table if not exists public.custom_roles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint custom_roles_name_length check (char_length(btrim(name)) between 1 and 80)
);

alter table public.workspace_members
  add column if not exists custom_role_id uuid references public.custom_roles(id) on delete set null;

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  detail text not null default '',
  created_at timestamptz not null default now(),
  constraint audit_logs_action_length check (char_length(action) between 1 and 80),
  constraint audit_logs_detail_length check (char_length(detail) <= 500)
);

create table if not exists public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null,
  token_hash text not null unique,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint api_tokens_label_length check (char_length(btrim(label)) between 1 and 80),
  constraint api_tokens_hash_length check (char_length(token_hash) between 32 and 128)
);

create table if not exists public.webhooks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  url text not null,
  event_kind text not null default 'task.created',
  created_at timestamptz not null default now(),
  constraint webhooks_url_length check (char_length(url) between 8 and 500),
  constraint webhooks_event_check check (event_kind in ('task.created', 'task.status'))
);

create table if not exists public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  webhook_id uuid not null references public.webhooks(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete set null,
  status text not null default 'pending',
  detail text not null default '',
  created_at timestamptz not null default now(),
  constraint webhook_deliveries_status_check check (status in ('pending', 'delivered', 'failed', 'blocked')),
  constraint webhook_deliveries_detail_length check (char_length(detail) <= 500)
);

create table if not exists public.clips (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete set null,
  storage_path text not null,
  title text not null default 'Clip',
  created_at timestamptz not null default now(),
  constraint clips_title_length check (char_length(title) between 1 and 160),
  constraint clips_path_length check (char_length(storage_path) between 1 and 400)
);

create table if not exists public.mind_maps (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  title text not null,
  mode text not null default 'blank',
  is_private boolean not null default false,
  color_by text not null default 'status',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mind_maps_title_length check (char_length(btrim(title)) between 1 and 160),
  constraint mind_maps_mode_check check (mode in ('blank', 'task')),
  constraint mind_maps_color_by_check check (color_by in ('status', 'list'))
);

create table if not exists public.mind_map_nodes (
  id uuid primary key default gen_random_uuid(),
  map_id uuid not null references public.mind_maps(id) on delete cascade,
  parent_id uuid references public.mind_map_nodes(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete set null,
  label text not null,
  color text not null default '#5F55EE',
  position integer not null default 0,
  x double precision not null default 0,
  y double precision not null default 0,
  created_at timestamptz not null default now(),
  constraint mind_map_nodes_label_length check (char_length(btrim(label)) between 1 and 300)
);

create table if not exists public.space_clickapps (
  space_id uuid primary key references public.spaces(id) on delete cascade,
  time_tracking boolean not null default true,
  sprints boolean not null default true,
  points boolean not null default true,
  tags boolean not null default true,
  priority boolean not null default true,
  custom_fields boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.user_open_tasks (
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  position integer not null default 0,
  opened_at timestamptz not null default now(),
  primary key (user_id, task_id)
);

create or replace function public.mind_map_can_read(p_map_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.mind_maps%rowtype;
begin
  select * into v from public.mind_maps m where m.id = p_map_id;
  if v.id is null or auth.uid() is null then
    return false;
  end if;
  if v.workspace_id not in (select public.current_workspace_ids()) then
    return false;
  end if;
  if v.is_private and v.created_by <> auth.uid() then
    return false;
  end if;
  return true;
end;
$$;

create or replace function public.mind_map_can_write(p_map_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.mind_map_can_read(p_map_id)
    and exists (
      select 1 from public.mind_maps m
      where m.id = p_map_id and public.can_write_workspace(m.workspace_id)
    );
$$;

revoke all on function public.mind_map_can_read(uuid) from public, anon;
revoke all on function public.mind_map_can_write(uuid) from public, anon;
grant execute on function public.mind_map_can_read(uuid) to authenticated;
grant execute on function public.mind_map_can_write(uuid) to authenticated;

alter table public.custom_roles enable row level security;
alter table public.audit_logs enable row level security;
alter table public.api_tokens enable row level security;
alter table public.webhooks enable row level security;
alter table public.webhook_deliveries enable row level security;
alter table public.clips enable row level security;
alter table public.mind_maps enable row level security;
alter table public.mind_map_nodes enable row level security;
alter table public.space_clickapps enable row level security;
alter table public.user_open_tasks enable row level security;

drop policy if exists custom_roles_select on public.custom_roles;
create policy custom_roles_select on public.custom_roles
  for select to authenticated
  using (workspace_id in (select public.current_workspace_ids()));
drop policy if exists custom_roles_insert on public.custom_roles;
create policy custom_roles_insert on public.custom_roles
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.is_workspace_admin(workspace_id)
  );
drop policy if exists custom_roles_delete on public.custom_roles;
create policy custom_roles_delete on public.custom_roles
  for delete to authenticated
  using (public.is_workspace_admin(workspace_id));

drop policy if exists audit_logs_select on public.audit_logs;
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (workspace_id in (select public.current_workspace_ids()));
drop policy if exists audit_logs_insert on public.audit_logs;
create policy audit_logs_insert on public.audit_logs
  for insert to authenticated
  with check (
    actor_id = auth.uid()
    and public.is_workspace_admin(workspace_id)
  );

drop policy if exists api_tokens_select on public.api_tokens;
create policy api_tokens_select on public.api_tokens
  for select to authenticated
  using (user_id = auth.uid());
drop policy if exists api_tokens_insert on public.api_tokens;
create policy api_tokens_insert on public.api_tokens
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );
drop policy if exists api_tokens_update on public.api_tokens;
create policy api_tokens_update on public.api_tokens
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists webhooks_select on public.webhooks;
create policy webhooks_select on public.webhooks
  for select to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and public.is_workspace_admin(workspace_id)
  );
drop policy if exists webhooks_insert on public.webhooks;
create policy webhooks_insert on public.webhooks
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.is_workspace_admin(workspace_id)
  );
drop policy if exists webhooks_delete on public.webhooks;
create policy webhooks_delete on public.webhooks
  for delete to authenticated
  using (public.is_workspace_admin(workspace_id));

drop policy if exists webhook_deliveries_select on public.webhook_deliveries;
create policy webhook_deliveries_select on public.webhook_deliveries
  for select to authenticated
  using (
    exists (
      select 1 from public.webhooks w
      where w.id = webhook_id
        and public.is_workspace_admin(w.workspace_id)
    )
  );
drop policy if exists webhook_deliveries_update on public.webhook_deliveries;
create policy webhook_deliveries_update on public.webhook_deliveries
  for update to authenticated
  using (
    exists (
      select 1 from public.webhooks w
      where w.id = webhook_id and public.is_workspace_admin(w.workspace_id)
    )
  )
  with check (
    exists (
      select 1 from public.webhooks w
      where w.id = webhook_id and public.is_workspace_admin(w.workspace_id)
    )
  );

drop policy if exists clips_select on public.clips;
create policy clips_select on public.clips
  for select to authenticated
  using (workspace_id in (select public.current_workspace_ids()));
drop policy if exists clips_insert on public.clips;
create policy clips_insert on public.clips
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );
drop policy if exists clips_update on public.clips;
create policy clips_update on public.clips
  for update to authenticated
  using (created_by = auth.uid() and public.can_write_workspace(workspace_id))
  with check (created_by = auth.uid());
drop policy if exists clips_delete on public.clips;
create policy clips_delete on public.clips
  for delete to authenticated
  using (created_by = auth.uid() or public.is_workspace_admin(workspace_id));

drop policy if exists mind_maps_select on public.mind_maps;
create policy mind_maps_select on public.mind_maps
  for select to authenticated
  using (public.mind_map_can_read(id));
drop policy if exists mind_maps_insert on public.mind_maps;
create policy mind_maps_insert on public.mind_maps
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );
drop policy if exists mind_maps_update on public.mind_maps;
create policy mind_maps_update on public.mind_maps
  for update to authenticated
  using (public.mind_map_can_write(id))
  with check (public.mind_map_can_write(id));
drop policy if exists mind_maps_delete on public.mind_maps;
create policy mind_maps_delete on public.mind_maps
  for delete to authenticated
  using (created_by = auth.uid() or public.is_workspace_admin(workspace_id));

drop policy if exists mind_map_nodes_select on public.mind_map_nodes;
create policy mind_map_nodes_select on public.mind_map_nodes
  for select to authenticated
  using (public.mind_map_can_read(map_id));
drop policy if exists mind_map_nodes_insert on public.mind_map_nodes;
create policy mind_map_nodes_insert on public.mind_map_nodes
  for insert to authenticated
  with check (public.mind_map_can_write(map_id));
drop policy if exists mind_map_nodes_update on public.mind_map_nodes;
create policy mind_map_nodes_update on public.mind_map_nodes
  for update to authenticated
  using (public.mind_map_can_write(map_id))
  with check (public.mind_map_can_write(map_id));
drop policy if exists mind_map_nodes_delete on public.mind_map_nodes;
create policy mind_map_nodes_delete on public.mind_map_nodes
  for delete to authenticated
  using (public.mind_map_can_write(map_id));

drop policy if exists space_clickapps_select on public.space_clickapps;
create policy space_clickapps_select on public.space_clickapps
  for select to authenticated
  using (
    exists (
      select 1 from public.spaces s
      where s.id = space_id
        and s.workspace_id in (select public.current_workspace_ids())
    )
  );
drop policy if exists space_clickapps_insert on public.space_clickapps;
create policy space_clickapps_insert on public.space_clickapps
  for insert to authenticated
  with check (
    exists (
      select 1 from public.spaces s
      where s.id = space_id and public.can_write_workspace(s.workspace_id)
    )
  );
drop policy if exists space_clickapps_update on public.space_clickapps;
create policy space_clickapps_update on public.space_clickapps
  for update to authenticated
  using (
    exists (
      select 1 from public.spaces s
      where s.id = space_id and public.can_write_workspace(s.workspace_id)
    )
  )
  with check (
    exists (
      select 1 from public.spaces s
      where s.id = space_id and public.can_write_workspace(s.workspace_id)
    )
  );

drop policy if exists user_open_tasks_select on public.user_open_tasks;
create policy user_open_tasks_select on public.user_open_tasks
  for select to authenticated
  using (user_id = auth.uid());
drop policy if exists user_open_tasks_insert on public.user_open_tasks;
create policy user_open_tasks_insert on public.user_open_tasks
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
  );
drop policy if exists user_open_tasks_update on public.user_open_tasks;
create policy user_open_tasks_update on public.user_open_tasks
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
drop policy if exists user_open_tasks_delete on public.user_open_tasks;
create policy user_open_tasks_delete on public.user_open_tasks
  for delete to authenticated
  using (user_id = auth.uid());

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

drop trigger if exists tasks_queue_webhooks on public.tasks;
create trigger tasks_queue_webhooks
  after insert or update of status on public.tasks
  for each row execute function public.queue_webhook_delivery();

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
    return;
  end if;
  select n.nspname into v_schema
  from pg_extension e
  join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pgcrypto'
  limit 1;
  if v_schema is null then
    return;
  end if;
  execute format(
    'select encode(%I.digest(convert_to($1, ''utf8''), ''sha256''), ''hex'')',
    v_schema
  ) into v_hash using p_token;
  select t.user_id, t.workspace_id into v_user, v_ws
  from public.api_tokens t
  where t.token_hash = v_hash and t.revoked_at is null
  limit 1;
  if v_user is null then
    return;
  end if;
  if not exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = v_ws and wm.user_id = v_user
  ) then
    return;
  end if;
  return query
  select tk.id, tk.task_name, tk.status, tk.priority, tk.list_id, s.workspace_id
  from public.tasks tk
  join public.lists l on l.id = tk.list_id
  join public.spaces s on s.id = l.space_id
  where s.workspace_id = v_ws
    and tk.deleted_at is null
    and (
      tk.is_private = false
      or tk.creator_id = v_user
      or exists (
        select 1 from public.task_assignees ta
        where ta.task_id = tk.id and ta.user_id = v_user
      )
    );
end;
$$;

revoke all on function public.tasks_for_personal_token(text) from public;
grant execute on function public.tasks_for_personal_token(text) to anon, authenticated;

create or replace function public.can_read_chat_asset(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when split_part(p_name, '/', 1) ~ '^[0-9a-fA-F-]{36}$'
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
    when split_part(p_name, '/', 1) ~ '^[0-9a-fA-F-]{36}$'
    then public.chat_can_post(split_part(p_name, '/', 1)::uuid)
    else false
  end;
$$;

create or replace function public.can_read_clip_asset(p_name text)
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
      and c.workspace_id in (select public.current_workspace_ids())
  );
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
      and c.created_by = auth.uid()
      and public.can_write_workspace(c.workspace_id)
  );
$$;

revoke all on function public.can_read_chat_asset(text) from public, anon;
revoke all on function public.can_write_chat_asset(text) from public, anon;
revoke all on function public.can_read_clip_asset(text) from public, anon;
revoke all on function public.can_write_clip_asset(text) from public, anon;
grant execute on function public.can_read_chat_asset(text) to authenticated;
grant execute on function public.can_write_chat_asset(text) to authenticated;
grant execute on function public.can_read_clip_asset(text) to authenticated;
grant execute on function public.can_write_clip_asset(text) to authenticated;

do $storage$
begin
  if to_regnamespace('storage') is null then
    raise exception 'storage schema is required';
  end if;
  insert into storage.buckets (id, name, public)
  values ('chat-attachments', 'chat-attachments', false)
  on conflict (id) do update set public = false;
  insert into storage.buckets (id, name, public)
  values ('clips', 'clips', false)
  on conflict (id) do update set public = false;
end
$storage$;

drop policy if exists chat_attachments_select on storage.objects;
create policy chat_attachments_select on storage.objects
  for select to authenticated
  using (bucket_id = 'chat-attachments' and public.can_read_chat_asset(name));
drop policy if exists chat_attachments_insert on storage.objects;
create policy chat_attachments_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'chat-attachments' and public.can_write_chat_asset(name));
drop policy if exists chat_attachments_delete on storage.objects;
create policy chat_attachments_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'chat-attachments' and public.can_write_chat_asset(name));

drop policy if exists clips_objects_select on storage.objects;
create policy clips_objects_select on storage.objects
  for select to authenticated
  using (bucket_id = 'clips' and public.can_read_clip_asset(name));
drop policy if exists clips_objects_insert on storage.objects;
create policy clips_objects_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'clips' and public.can_write_clip_asset(name));
drop policy if exists clips_objects_delete on storage.objects;
create policy clips_objects_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'clips' and public.can_write_clip_asset(name));

do $pub$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.chat_messages;
    exception
      when duplicate_object then null;
      when others then
        if sqlerrm ilike '%already member%' then null; else raise; end if;
    end;
  end if;
end
$pub$;

revoke all on table public.chat_channels from anon, authenticated;
revoke all on table public.chat_members from anon, authenticated;
revoke all on table public.chat_exclusions from anon, authenticated;
revoke all on table public.chat_messages from anon, authenticated;
revoke all on table public.chat_reactions from anon, authenticated;
revoke all on table public.chat_reads from anon, authenticated;
revoke all on table public.meetings from anon, authenticated;
revoke all on table public.time_entries from anon, authenticated;
revoke all on table public.sprint_folders from anon, authenticated;
revoke all on table public.sprints from anon, authenticated;
revoke all on table public.sprint_tasks from anon, authenticated;
revoke all on table public.goal_folders from anon, authenticated;
revoke all on table public.goals from anon, authenticated;
revoke all on table public.goal_targets from anon, authenticated;
revoke all on table public.dashboards from anon, authenticated;
revoke all on table public.dashboard_widgets from anon, authenticated;
revoke all on table public.forms from anon, authenticated;
revoke all on table public.automations from anon, authenticated;
revoke all on table public.automation_runs from anon, authenticated;
revoke all on table public.task_templates from anon, authenticated;
revoke all on table public.list_templates from anon, authenticated;
revoke all on table public.custom_roles from anon, authenticated;
revoke all on table public.audit_logs from anon, authenticated;
revoke all on table public.api_tokens from anon, authenticated;
revoke all on table public.webhooks from anon, authenticated;
revoke all on table public.webhook_deliveries from anon, authenticated;
revoke all on table public.clips from anon, authenticated;
revoke all on table public.mind_maps from anon, authenticated;
revoke all on table public.mind_map_nodes from anon, authenticated;
revoke all on table public.space_clickapps from anon, authenticated;
revoke all on table public.user_open_tasks from anon, authenticated;

grant select, insert, update, delete on table public.chat_channels to authenticated;
grant select, insert, delete on table public.chat_members to authenticated;
grant select, insert, delete on table public.chat_exclusions to authenticated;
grant select, insert, update, delete on table public.chat_messages to authenticated;
grant select, insert, delete on table public.chat_reactions to authenticated;
grant select, insert, update on table public.chat_reads to authenticated;
grant select, insert, update, delete on table public.meetings to authenticated;
grant select, insert, update, delete on table public.time_entries to authenticated;
grant select, insert, update, delete on table public.sprint_folders to authenticated;
grant select, insert, update, delete on table public.sprints to authenticated;
grant select, insert, update, delete on table public.sprint_tasks to authenticated;
grant select, insert, update, delete on table public.goal_folders to authenticated;
grant select, insert, update, delete on table public.goals to authenticated;
grant select, insert, update, delete on table public.goal_targets to authenticated;
grant select, insert, update, delete on table public.dashboards to authenticated;
grant select, insert, update, delete on table public.dashboard_widgets to authenticated;
grant select, insert, update, delete on table public.forms to authenticated;
grant select, insert, update, delete on table public.automations to authenticated;
grant select on table public.automation_runs to authenticated;
grant select, insert, delete on table public.task_templates to authenticated;
grant select, insert, delete on table public.list_templates to authenticated;
grant select, insert, delete on table public.custom_roles to authenticated;
grant select, insert on table public.audit_logs to authenticated;
grant select, insert, update on table public.api_tokens to authenticated;
grant select, insert, delete on table public.webhooks to authenticated;
grant select, update on table public.webhook_deliveries to authenticated;
grant select, insert, update, delete on table public.clips to authenticated;
grant select, insert, update, delete on table public.mind_maps to authenticated;
grant select, insert, update, delete on table public.mind_map_nodes to authenticated;
grant select, insert, update on table public.space_clickapps to authenticated;
grant select, insert, update, delete on table public.user_open_tasks to authenticated;
