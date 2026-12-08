-- 0021_whiteboards.sql
-- Whiteboard hub, infinite canvas items, versioned snapshots, permissions,
-- sanitized text/image URLs, and private storage bucket. No USING (true).

create table if not exists public.whiteboards (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  title text not null,
  visibility text not null default 'private',
  viewport jsonb not null default '{"x":0,"y":0,"zoom":1}'::jsonb,
  is_template boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint whiteboards_title_length check (char_length(btrim(title)) between 1 and 200),
  constraint whiteboards_visibility_check check (visibility in ('private', 'protected', 'public'))
);

create table if not exists public.whiteboard_permissions (
  whiteboard_id uuid not null references public.whiteboards(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  access text not null,
  created_at timestamptz not null default now(),
  primary key (whiteboard_id, user_id),
  constraint whiteboard_permissions_access_check check (access in ('view', 'comment', 'edit'))
);

create table if not exists public.whiteboard_items (
  id uuid primary key default gen_random_uuid(),
  whiteboard_id uuid not null references public.whiteboards(id) on delete cascade,
  kind text not null,
  x double precision not null default 0,
  y double precision not null default 0,
  width double precision not null default 180,
  height double precision not null default 120,
  z_index integer not null default 0,
  group_id text,
  text_content text not null default '',
  color text not null default '#FEF08A',
  points jsonb not null default '[]'::jsonb,
  from_item_id uuid,
  to_item_id uuid,
  image_path text,
  image_url text,
  frame_order integer not null default 0,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint whiteboard_items_kind_check
    check (kind in ('rect', 'ellipse', 'sticky', 'freehand', 'text', 'frame', 'image', 'connector')),
  constraint whiteboard_items_size_check check (width >= 0 and height >= 0),
  constraint whiteboard_items_image_url_safe
    check (image_url is null or image_url ~* '^https?://')
);

create table if not exists public.whiteboard_versions (
  id uuid primary key default gen_random_uuid(),
  whiteboard_id uuid not null references public.whiteboards(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  label text not null default 'Snapshot',
  snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint whiteboard_versions_label_length check (char_length(btrim(label)) between 1 and 200)
);

create index if not exists whiteboards_workspace_idx
  on public.whiteboards (workspace_id, updated_at desc);
create index if not exists whiteboard_items_board_idx
  on public.whiteboard_items (whiteboard_id, z_index, created_at);
create index if not exists whiteboard_versions_board_idx
  on public.whiteboard_versions (whiteboard_id, created_at desc);

drop trigger if exists whiteboards_set_updated_at on public.whiteboards;
create trigger whiteboards_set_updated_at
  before update on public.whiteboards
  for each row execute function public.set_updated_at();

drop trigger if exists whiteboard_items_set_updated_at on public.whiteboard_items;
create trigger whiteboard_items_set_updated_at
  before update on public.whiteboard_items
  for each row execute function public.set_updated_at();

create or replace function public.sanitize_whiteboard_item()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.text_content := public.sanitize_rich_text(coalesce(new.text_content, ''));
  if new.image_url is not null then
    new.image_url := nullif(btrim(new.image_url), '');
  end if;
  return new;
end;
$$;

drop trigger if exists whiteboard_items_sanitize on public.whiteboard_items;
create trigger whiteboard_items_sanitize
  before insert or update on public.whiteboard_items
  for each row execute function public.sanitize_whiteboard_item();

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
  if v_board.created_by = auth.uid() then
    return 'edit';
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
  if v_board.workspace_id not in (select public.current_workspace_ids()) then
    return null;
  end if;
  if public.is_workspace_admin(v_board.workspace_id) then
    return 'edit';
  end if;
  return 'view';
end;
$$;

revoke all on function public.whiteboard_access_level(uuid) from public, anon;
grant execute on function public.whiteboard_access_level(uuid) to authenticated;

alter table public.whiteboards enable row level security;
alter table public.whiteboard_permissions enable row level security;
alter table public.whiteboard_items enable row level security;
alter table public.whiteboard_versions enable row level security;

-- Inline created_by = auth.uid() ensures INSERT ... RETURNING * never hits 403.
drop policy if exists whiteboards_select on public.whiteboards;
create policy whiteboards_select on public.whiteboards
  for select to authenticated
  using (
    created_by = auth.uid()
    or public.whiteboard_access_level(id) is not null
  );

drop policy if exists whiteboards_insert on public.whiteboards;
create policy whiteboards_insert on public.whiteboards
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );

drop policy if exists whiteboards_update on public.whiteboards;
create policy whiteboards_update on public.whiteboards
  for update to authenticated
  using (public.whiteboard_access_level(id) = 'edit')
  with check (public.whiteboard_access_level(id) = 'edit');

drop policy if exists whiteboards_delete on public.whiteboards;
create policy whiteboards_delete on public.whiteboards
  for delete to authenticated
  using (public.whiteboard_access_level(id) = 'edit');

drop policy if exists whiteboard_permissions_select on public.whiteboard_permissions;
create policy whiteboard_permissions_select on public.whiteboard_permissions
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.whiteboard_access_level(whiteboard_id) is not null
  );

drop policy if exists whiteboard_permissions_insert on public.whiteboard_permissions;
create policy whiteboard_permissions_insert on public.whiteboard_permissions
  for insert to authenticated
  with check (public.whiteboard_access_level(whiteboard_id) = 'edit');

drop policy if exists whiteboard_permissions_update on public.whiteboard_permissions;
create policy whiteboard_permissions_update on public.whiteboard_permissions
  for update to authenticated
  using (public.whiteboard_access_level(whiteboard_id) = 'edit')
  with check (public.whiteboard_access_level(whiteboard_id) = 'edit');

drop policy if exists whiteboard_permissions_delete on public.whiteboard_permissions;
create policy whiteboard_permissions_delete on public.whiteboard_permissions
  for delete to authenticated
  using (public.whiteboard_access_level(whiteboard_id) = 'edit');

drop policy if exists whiteboard_items_select on public.whiteboard_items;
create policy whiteboard_items_select on public.whiteboard_items
  for select to authenticated
  using (public.whiteboard_access_level(whiteboard_id) is not null);

drop policy if exists whiteboard_items_insert on public.whiteboard_items;
create policy whiteboard_items_insert on public.whiteboard_items
  for insert to authenticated
  with check (public.whiteboard_access_level(whiteboard_id) = 'edit');

drop policy if exists whiteboard_items_update on public.whiteboard_items;
create policy whiteboard_items_update on public.whiteboard_items
  for update to authenticated
  using (public.whiteboard_access_level(whiteboard_id) = 'edit')
  with check (public.whiteboard_access_level(whiteboard_id) = 'edit');

drop policy if exists whiteboard_items_delete on public.whiteboard_items;
create policy whiteboard_items_delete on public.whiteboard_items
  for delete to authenticated
  using (public.whiteboard_access_level(whiteboard_id) = 'edit');

drop policy if exists whiteboard_versions_select on public.whiteboard_versions;
create policy whiteboard_versions_select on public.whiteboard_versions
  for select to authenticated
  using (public.whiteboard_access_level(whiteboard_id) is not null);

drop policy if exists whiteboard_versions_insert on public.whiteboard_versions;
create policy whiteboard_versions_insert on public.whiteboard_versions
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.whiteboard_access_level(whiteboard_id) = 'edit'
  );

drop policy if exists whiteboard_versions_delete on public.whiteboard_versions;
create policy whiteboard_versions_delete on public.whiteboard_versions
  for delete to authenticated
  using (public.whiteboard_access_level(whiteboard_id) = 'edit');

revoke all on table public.whiteboards from anon, authenticated;
revoke all on table public.whiteboard_permissions from anon, authenticated;
revoke all on table public.whiteboard_items from anon, authenticated;
revoke all on table public.whiteboard_versions from anon, authenticated;
grant select, insert, update, delete on table public.whiteboards to authenticated;
grant select, insert, update, delete on table public.whiteboard_permissions to authenticated;
grant select, insert, update, delete on table public.whiteboard_items to authenticated;
grant select, insert, delete on table public.whiteboard_versions to authenticated;

create or replace function public.can_read_whiteboard_asset(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when split_part(p_name, '/', 1) ~ '^[0-9a-fA-F-]{36}$'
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
    when split_part(p_name, '/', 1) ~ '^[0-9a-fA-F-]{36}$'
    then public.whiteboard_access_level(split_part(p_name, '/', 1)::uuid) = 'edit'
    else false
  end;
$$;

revoke all on function public.can_read_whiteboard_asset(text) from public, anon;
revoke all on function public.can_write_whiteboard_asset(text) from public, anon;
grant execute on function public.can_read_whiteboard_asset(text) to authenticated;
grant execute on function public.can_write_whiteboard_asset(text) to authenticated;

do $storage$
begin
  if to_regnamespace('storage') is null then
    raise exception 'storage schema is required for whiteboard assets';
  end if;
  insert into storage.buckets (id, name, public)
  values ('whiteboard-assets', 'whiteboard-assets', false)
  on conflict (id) do update set public = false;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit'
  ) then
    update storage.buckets set file_size_limit = 5242880 where id = 'whiteboard-assets';
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types'
  ) then
    update storage.buckets
       set allowed_mime_types = array['image/png', 'image/jpeg', 'image/gif', 'image/webp']
     where id = 'whiteboard-assets';
  end if;
end
$storage$;

drop policy if exists whiteboard_assets_select on storage.objects;
create policy whiteboard_assets_select on storage.objects
  for select to authenticated
  using (bucket_id = 'whiteboard-assets' and public.can_read_whiteboard_asset(name));

drop policy if exists whiteboard_assets_insert on storage.objects;
create policy whiteboard_assets_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'whiteboard-assets' and public.can_write_whiteboard_asset(name));

drop policy if exists whiteboard_assets_update on storage.objects;
create policy whiteboard_assets_update on storage.objects
  for update to authenticated
  using (bucket_id = 'whiteboard-assets' and public.can_write_whiteboard_asset(name))
  with check (bucket_id = 'whiteboard-assets' and public.can_write_whiteboard_asset(name));

drop policy if exists whiteboard_assets_delete on storage.objects;
create policy whiteboard_assets_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'whiteboard-assets' and public.can_write_whiteboard_asset(name));
