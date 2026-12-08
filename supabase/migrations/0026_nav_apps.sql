-- 0026_nav_apps.sql
-- Sidebar layout, labs flags, App Center connections, posts, skills, AI chats, and teams.
-- Additive. RLS on every new table. No USING (true).

alter table public.user_workspace_settings
  add column if not exists nav_layout jsonb not null default '{}'::jsonb,
  add column if not exists labs jsonb not null default '{}'::jsonb;

create table if not exists public.app_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  app_key text not null,
  app_name text not null,
  category text not null,
  created_at timestamptz not null default now(),
  constraint app_connections_key_length check (char_length(app_key) between 1 and 80),
  constraint app_connections_name_length check (char_length(app_name) between 1 and 120),
  constraint app_connections_unique unique (workspace_id, app_key)
);

create table if not exists public.custom_mcps (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  url text not null,
  created_at timestamptz not null default now(),
  constraint custom_mcps_name_length check (char_length(btrim(name)) between 1 and 120),
  constraint custom_mcps_url_length check (char_length(url) between 8 and 500)
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now(),
  constraint posts_body_length check (char_length(btrim(body)) between 1 and 4000)
);

create table if not exists public.skills (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  prompt text not null,
  created_at timestamptz not null default now(),
  constraint skills_title_length check (char_length(btrim(title)) between 1 and 160),
  constraint skills_prompt_length check (char_length(prompt) between 1 and 8000)
);

create table if not exists public.ai_chats (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New chat',
  created_at timestamptz not null default now(),
  constraint ai_chats_title_length check (char_length(title) between 1 and 160)
);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.ai_chats(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  role text not null,
  body text not null,
  created_at timestamptz not null default now(),
  constraint ai_messages_role_check check (role in ('user', 'assistant')),
  constraint ai_messages_body_length check (char_length(body) between 1 and 8000)
);

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  constraint teams_name_length check (char_length(btrim(name)) between 1 and 120)
);

create table if not exists public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

alter table public.app_connections enable row level security;
alter table public.custom_mcps enable row level security;
alter table public.posts enable row level security;
alter table public.skills enable row level security;
alter table public.ai_chats enable row level security;
alter table public.ai_messages enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;

drop policy if exists app_connections_select on public.app_connections;
create policy app_connections_select on public.app_connections
  for select to authenticated
  using (workspace_id in (select public.current_workspace_ids()));
drop policy if exists app_connections_insert on public.app_connections;
create policy app_connections_insert on public.app_connections
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );
drop policy if exists app_connections_delete on public.app_connections;
create policy app_connections_delete on public.app_connections
  for delete to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (user_id = auth.uid() or public.is_workspace_admin(workspace_id))
  );

drop policy if exists custom_mcps_select on public.custom_mcps;
create policy custom_mcps_select on public.custom_mcps
  for select to authenticated
  using (workspace_id in (select public.current_workspace_ids()));
drop policy if exists custom_mcps_insert on public.custom_mcps;
create policy custom_mcps_insert on public.custom_mcps
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );
drop policy if exists custom_mcps_delete on public.custom_mcps;
create policy custom_mcps_delete on public.custom_mcps
  for delete to authenticated
  using (user_id = auth.uid() or public.is_workspace_admin(workspace_id));

drop policy if exists posts_select on public.posts;
create policy posts_select on public.posts
  for select to authenticated
  using (workspace_id in (select public.current_workspace_ids()));
drop policy if exists posts_insert on public.posts;
create policy posts_insert on public.posts
  for insert to authenticated
  with check (
    author_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );
drop policy if exists posts_delete on public.posts;
create policy posts_delete on public.posts
  for delete to authenticated
  using (author_id = auth.uid() or public.is_workspace_admin(workspace_id));

drop policy if exists skills_select on public.skills;
create policy skills_select on public.skills
  for select to authenticated
  using (user_id = auth.uid() and workspace_id in (select public.current_workspace_ids()));
drop policy if exists skills_insert on public.skills;
create policy skills_insert on public.skills
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );
drop policy if exists skills_delete on public.skills;
create policy skills_delete on public.skills
  for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists ai_chats_select on public.ai_chats;
create policy ai_chats_select on public.ai_chats
  for select to authenticated
  using (user_id = auth.uid() and workspace_id in (select public.current_workspace_ids()));
drop policy if exists ai_chats_insert on public.ai_chats;
create policy ai_chats_insert on public.ai_chats
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
  );
drop policy if exists ai_chats_delete on public.ai_chats;
create policy ai_chats_delete on public.ai_chats
  for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists ai_messages_select on public.ai_messages;
create policy ai_messages_select on public.ai_messages
  for select to authenticated
  using (
    exists (
      select 1 from public.ai_chats c
      where c.id = chat_id and c.user_id = auth.uid()
    )
  );
drop policy if exists ai_messages_insert on public.ai_messages;
create policy ai_messages_insert on public.ai_messages
  for insert to authenticated
  with check (
    author_id = auth.uid()
    and exists (
      select 1 from public.ai_chats c
      where c.id = chat_id and c.user_id = auth.uid()
    )
  );

drop policy if exists teams_select on public.teams;
create policy teams_select on public.teams
  for select to authenticated
  using (workspace_id in (select public.current_workspace_ids()));
drop policy if exists teams_insert on public.teams;
create policy teams_insert on public.teams
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );
drop policy if exists teams_delete on public.teams;
create policy teams_delete on public.teams
  for delete to authenticated
  using (created_by = auth.uid() or public.is_workspace_admin(workspace_id));

drop policy if exists team_members_select on public.team_members;
create policy team_members_select on public.team_members
  for select to authenticated
  using (
    exists (
      select 1 from public.teams t
      where t.id = team_id and t.workspace_id in (select public.current_workspace_ids())
    )
  );
drop policy if exists team_members_insert on public.team_members;
create policy team_members_insert on public.team_members
  for insert to authenticated
  with check (
    exists (
      select 1 from public.teams t
      where t.id = team_id and public.can_write_workspace(t.workspace_id)
    )
  );
drop policy if exists team_members_delete on public.team_members;
create policy team_members_delete on public.team_members
  for delete to authenticated
  using (
    exists (
      select 1 from public.teams t
      where t.id = team_id and public.can_write_workspace(t.workspace_id)
    )
  );

revoke all on table public.app_connections from anon, authenticated;
revoke all on table public.custom_mcps from anon, authenticated;
revoke all on table public.posts from anon, authenticated;
revoke all on table public.skills from anon, authenticated;
revoke all on table public.ai_chats from anon, authenticated;
revoke all on table public.ai_messages from anon, authenticated;
revoke all on table public.teams from anon, authenticated;
revoke all on table public.team_members from anon, authenticated;

grant select, insert, delete on table public.app_connections to authenticated;
grant select, insert, delete on table public.custom_mcps to authenticated;
grant select, insert, delete on table public.posts to authenticated;
grant select, insert, delete on table public.skills to authenticated;
grant select, insert, delete on table public.ai_chats to authenticated;
grant select, insert on table public.ai_messages to authenticated;
grant select, insert, delete on table public.teams to authenticated;
grant select, insert, delete on table public.team_members to authenticated;
