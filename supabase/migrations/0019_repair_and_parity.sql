-- 0019_repair_and_parity.sql
-- Additive schema updates for Space-scoped docs, Inbox notification preferences,
-- and admin visibility into container_access grants. No USING (true).

alter table public.docs
  add column if not exists space_id uuid references public.spaces(id) on delete set null;

create index if not exists docs_space_idx
  on public.docs (space_id, updated_at desc)
  where space_id is not null;

alter table public.user_workspace_settings
  add column if not exists notify_in_app boolean not null default true,
  add column if not exists notify_email boolean not null default false,
  add column if not exists notify_push boolean not null default false;

drop policy if exists container_access_select on public.container_access;
create policy container_access_select on public.container_access
  for select to authenticated
  using (
    (user_id = auth.uid() or public.is_workspace_admin(workspace_id))
    and workspace_id in (select public.current_workspace_ids())
  );
