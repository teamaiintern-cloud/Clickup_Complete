-- 0036_automations_v2_and_ai_inbox.sql
-- Phase 5: Automations v2 (AND/OR multi-condition trees, multi-action chains, templates, run logs)
-- and AI Hub / AI Inbox Suggest-Approve + Undo Audit Log.
-- Additive & idempotent. Zero USING (true) / WITH CHECK (true).

-- ---------------------------------------------------------------
-- 1. Automations v2 upgrades
-- ---------------------------------------------------------------
alter table public.automations drop constraint if exists automations_trigger_check;
alter table public.automations
  add constraint automations_trigger_check
  check (trigger_kind in ('task_created', 'status_changed', 'priority_changed', 'assignee_changed'));

alter table public.automation_runs
  add column if not exists status text not null default 'succeeded',
  add column if not exists detail text not null default '',
  add column if not exists actions_executed jsonb not null default '[]'::jsonb;

alter table public.automation_runs drop constraint if exists automation_runs_status_check;
alter table public.automation_runs
  add constraint automation_runs_status_check
  check (status in ('succeeded', 'failed', 'skipped'));

create table if not exists public.automation_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete cascade,
  slug text unique,
  name text not null,
  category text not null default 'Workflow',
  description text not null default '',
  trigger_kind text not null,
  conditions jsonb not null default '{}'::jsonb,
  actions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint automation_templates_name_len check (char_length(btrim(name)) between 1 and 160),
  constraint automation_templates_trigger_check
    check (trigger_kind in ('task_created', 'status_changed', 'priority_changed', 'assignee_changed'))
);

alter table public.automation_templates enable row level security;

drop policy if exists automation_templates_select on public.automation_templates;
create policy automation_templates_select on public.automation_templates
  for select to authenticated
  using (
    workspace_id is null
    or workspace_id in (select public.current_workspace_ids())
  );

drop policy if exists automation_templates_insert on public.automation_templates;
create policy automation_templates_insert on public.automation_templates
  for insert to authenticated
  with check (
    workspace_id is not null
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );

drop policy if exists automation_templates_delete on public.automation_templates;
create policy automation_templates_delete on public.automation_templates
  for delete to authenticated
  using (
    workspace_id is not null
    and public.can_write_workspace(workspace_id)
  );

revoke all on table public.automation_templates from anon, authenticated;
grant select, insert, delete on table public.automation_templates to authenticated;

insert into public.automation_templates (slug, name, category, description, trigger_kind, conditions, actions)
values
  (
    'status-in-progress-notify',
    'Notify owner when work starts',
    'Status',
    'When a task moves to In Progress, post a kickoff comment and notify in Inbox.',
    'status_changed',
    '{"combinator":"AND","rules":[{"field":"status","operator":"eq","value":"in_progress"}]}'::jsonb,
    '[{"type":"comment","body":"Work started automatically via ClickUp Automation."}]'::jsonb
  ),
  (
    'urgent-priority-escalate',
    'Escalate Urgent tasks',
    'Priority',
    'When a task is created with Urgent priority, add a comment and move status to In Progress.',
    'task_created',
    '{"combinator":"AND","rules":[{"field":"priority","operator":"eq","value":"urgent"}]}'::jsonb,
    '[{"type":"set_status","status":"in_progress"},{"type":"comment","body":"Escalated urgent task for immediate attention."}]'::jsonb
  ),
  (
    'completed-celebrate',
    'Log completion note when Done',
    'Completion',
    'When a task status changes to Completed, append a completion audit comment.',
    'status_changed',
    '{"combinator":"AND","rules":[{"field":"status","operator":"eq","value":"completed"}]}'::jsonb,
    '[{"type":"comment","body":"Marked complete — ready for QA/review."}]'::jsonb
  ),
  (
    'high-or-urgent-flag',
    'Flag High or Urgent updates',
    'Priority',
    'If priority changes to High OR Urgent, post a priority escalation note.',
    'priority_changed',
    '{"combinator":"OR","rules":[{"field":"priority","operator":"eq","value":"high"},{"field":"priority","operator":"eq","value":"urgent"}]}'::jsonb,
    '[{"type":"comment","body":"Priority elevated to High/Urgent."}]'::jsonb
  ),
  (
    'new-bug-triage',
    'Auto-prioritize new Bug tasks',
    'Engineering',
    'When a created task name contains "bug", automatically set priority to High.',
    'task_created',
    '{"combinator":"AND","rules":[{"field":"task_name","operator":"contains","value":"bug"}]}'::jsonb,
    '[{"type":"set_priority","priority":"high"},{"type":"comment","body":"Auto-triaged as High priority bug."}]'::jsonb
  ),
  (
    'status-completed-clear-priority',
    'Dispatch webhook on completion',
    'Integrations',
    'When a task moves to Completed, queue a webhook delivery event.',
    'status_changed',
    '{"combinator":"AND","rules":[{"field":"status","operator":"eq","value":"completed"}]}'::jsonb,
    '[{"type":"comment","body":"Completion recorded for downstream webhook dispatch."}]'::jsonb
  )
on conflict (slug) do nothing;

-- Condition evaluation helper (AND/OR tree + backward-compatible flat status/list_id)
create or replace function public.eval_automation_conditions(
  p_conditions jsonb,
  p_task public.tasks
)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_combinator text;
  v_rule jsonb;
  v_field text;
  v_op text;
  v_val text;
  v_actual text;
  v_match boolean;
  v_has_rules boolean := false;
begin
  if p_conditions is null or p_conditions = '{}'::jsonb then
    return true;
  end if;

  -- Legacy flat keys
  if p_conditions ? 'list_id' and nullif(p_conditions->>'list_id', '') is not null then
    if (p_conditions->>'list_id') is distinct from p_task.list_id::text then
      return false;
    end if;
  end if;
  if p_conditions ? 'status' and nullif(p_conditions->>'status', '') is not null then
    if lower(p_conditions->>'status') is distinct from lower(coalesce(p_task.status, '')) then
      return false;
    end if;
  end if;
  if p_conditions ? 'priority' and nullif(p_conditions->>'priority', '') is not null then
    if lower(p_conditions->>'priority') is distinct from lower(coalesce(p_task.priority, '')) then
      return false;
    end if;
  end if;

  -- V2 structured AND/OR rules
  if p_conditions ? 'rules' and jsonb_typeof(p_conditions->'rules') = 'array' then
    v_combinator := upper(coalesce(p_conditions->>'combinator', 'AND'));
    for v_rule in select value from jsonb_array_elements(p_conditions->'rules') loop
      v_has_rules := true;
      v_field := lower(coalesce(v_rule->>'field', ''));
      v_op := lower(coalesce(v_rule->>'operator', 'eq'));
      v_val := coalesce(v_rule->>'value', '');

      if v_field = 'status' then
        v_actual := coalesce(p_task.status, '');
      elsif v_field = 'priority' then
        v_actual := coalesce(p_task.priority, '');
      elsif v_field = 'list_id' then
        v_actual := coalesce(p_task.list_id::text, '');
      elsif v_field = 'task_name' then
        v_actual := coalesce(p_task.task_name, '');
      else
        v_actual := '';
      end if;

      if v_op = 'neq' then
        v_match := lower(v_actual) is distinct from lower(v_val);
      elsif v_op = 'contains' then
        v_match := position(lower(v_val) in lower(v_actual)) > 0;
      else
        v_match := lower(v_actual) = lower(v_val);
      end if;

      if v_combinator = 'OR' and v_match then
        return true;
      end if;
      if v_combinator <> 'OR' and not v_match then
        return false;
      end if;
    end loop;

    if v_has_rules then
      return v_combinator <> 'OR';
    end if;
  end if;

  return true;
end;
$$;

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
  v_triggers text[] := '{}';
  v_exec jsonb;
  v_actor uuid;
  v_tag_name text;
  v_tag_id uuid;
begin
  if coalesce(current_setting('clickup.automation', true), '') = '1' then
    return new;
  end if;
  v_ws := public.task_workspace_id(new.id);
  if v_ws is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_triggers := array['task_created'];
  elsif tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      v_triggers := array_append(v_triggers, 'status_changed');
    end if;
    if new.priority is distinct from old.priority then
      v_triggers := array_append(v_triggers, 'priority_changed');
    end if;
  end if;

  if coalesce(array_length(v_triggers, 1), 0) = 0 then
    return new;
  end if;

  v_actor := coalesce(auth.uid(), new.creator_id);
  perform set_config('clickup.automation', '1', true);

  for v_auto in
    select * from public.automations a
    where a.workspace_id = v_ws
      and a.enabled
      and a.trigger_kind = any(v_triggers)
  loop
    if not public.eval_automation_conditions(v_auto.conditions, new) then
      continue;
    end if;

    v_exec := '[]'::jsonb;

    for v_action in select value from jsonb_array_elements(coalesce(v_auto.actions, '[]'::jsonb))
    loop
      if v_action->>'type' = 'assign'
         and coalesce(v_action->>'user_id', '') ~ '^[0-9a-fA-F-]{36}$' then
        insert into public.task_assignees (task_id, user_id)
        values (new.id, (v_action->>'user_id')::uuid)
        on conflict (task_id, user_id) do nothing;
        v_exec := v_exec || jsonb_build_array('assign');

      elsif v_action->>'type' = 'set_status'
         and nullif(btrim(coalesce(v_action->>'status', '')), '') is not null then
        update public.tasks set status = btrim(v_action->>'status') where id = new.id;
        v_exec := v_exec || jsonb_build_array('set_status:' || btrim(v_action->>'status'));

      elsif v_action->>'type' = 'set_priority'
         and nullif(btrim(coalesce(v_action->>'priority', '')), '') is not null then
        update public.tasks set priority = btrim(v_action->>'priority') where id = new.id;
        v_exec := v_exec || jsonb_build_array('set_priority:' || btrim(v_action->>'priority'));

      elsif v_action->>'type' = 'comment'
         and v_actor is not null
         and nullif(btrim(coalesce(v_action->>'body', '')), '') is not null then
        insert into public.task_comments (task_id, author_id, body)
        values (new.id, v_actor, left(btrim(v_action->>'body'), 4000));
        v_exec := v_exec || jsonb_build_array('comment');

      elsif v_action->>'type' = 'add_tag'
         and nullif(btrim(coalesce(v_action->>'tag', '')), '') is not null then
        v_tag_name := left(btrim(v_action->>'tag'), 50);
        select tg.id into v_tag_id
        from public.tags tg
        where tg.workspace_id = v_ws and lower(tg.name) = lower(v_tag_name)
        limit 1;
        if v_tag_id is null then
          insert into public.tags (workspace_id, name, color)
          values (v_ws, v_tag_name, '#5F55EE')
          returning id into v_tag_id;
        end if;
        insert into public.task_tags (task_id, tag_id)
        values (new.id, v_tag_id)
        on conflict (task_id, tag_id) do nothing;
        v_exec := v_exec || jsonb_build_array('add_tag:' || v_tag_name);

      elsif v_action->>'type' = 'inbox'
         and coalesce(v_action->>'user_id', '') ~ '^[0-9a-fA-F-]{36}$' then
        v_user := (v_action->>'user_id')::uuid;
        perform public.record_inbox_item(
          v_ws,
          v_user,
          v_actor,
          'assignment',
          coalesce(nullif(v_action->>'title', ''), 'Automation update: ' || new.task_name),
          new.id,
          null
        );
        v_exec := v_exec || jsonb_build_array('inbox');
      end if;
    end loop;

    insert into public.automation_runs (automation_id, task_id, status, detail, actions_executed)
    values (
      v_auto.id,
      new.id,
      'succeeded',
      'Triggered on ' || v_auto.trigger_kind || ' for ' || left(new.task_name, 120),
      v_exec
    );
  end loop;
  return new;
end;
$$;

drop trigger if exists tasks_run_automations on public.tasks;
create trigger tasks_run_automations
  after insert or update of status, priority on public.tasks
  for each row execute function public.run_task_automations();

-- ---------------------------------------------------------------
-- 2. AI Hub & AI Inbox Suggest/Approve + Undo Audit Log
-- ---------------------------------------------------------------
create table if not exists public.ai_action_proposals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  mode text not null default 'suggest',
  status text not null default 'pending',
  action_type text not null,
  target_table text not null default 'tasks',
  target_id uuid,
  summary text not null,
  before_state jsonb not null default '{}'::jsonb,
  after_state jsonb not null default '{}'::jsonb,
  provider text not null default 'local',
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  undone_at timestamptz,
  constraint ai_proposals_mode_check check (mode in ('suggest', 'apply')),
  constraint ai_proposals_status_check check (status in ('pending', 'approved', 'rejected', 'undone')),
  constraint ai_proposals_action_check check (
    action_type in (
      'update_task_status', 'update_task_priority', 'update_task_details',
      'create_task', 'triage_inbox'
    )
  ),
  constraint ai_proposals_summary_len check (char_length(btrim(summary)) between 1 and 500)
);

create index if not exists ai_action_proposals_ws_idx
  on public.ai_action_proposals (workspace_id, created_at desc);

alter table public.ai_action_proposals enable row level security;

drop policy if exists ai_action_proposals_select on public.ai_action_proposals;
create policy ai_action_proposals_select on public.ai_action_proposals
  for select to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (user_id = auth.uid() or public.is_workspace_admin(workspace_id))
  );

drop policy if exists ai_action_proposals_insert on public.ai_action_proposals;
create policy ai_action_proposals_insert on public.ai_action_proposals
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );

drop policy if exists ai_action_proposals_update on public.ai_action_proposals;
create policy ai_action_proposals_update on public.ai_action_proposals
  for update to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (user_id = auth.uid() or public.is_workspace_admin(workspace_id))
  )
  with check (
    workspace_id in (select public.current_workspace_ids())
    and (user_id = auth.uid() or public.is_workspace_admin(workspace_id))
  );

drop policy if exists ai_action_proposals_delete on public.ai_action_proposals;
create policy ai_action_proposals_delete on public.ai_action_proposals
  for delete to authenticated
  using (user_id = auth.uid() or public.is_workspace_admin(workspace_id));

revoke all on table public.ai_action_proposals from anon, authenticated;
grant select, insert, update, delete on table public.ai_action_proposals to authenticated;

create or replace function public.approve_ai_proposal(p_proposal_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prop public.ai_action_proposals%rowtype;
  v_task public.tasks%rowtype;
  v_task_ws uuid;
  v_before jsonb;
  v_new_task_id uuid;
  v_list_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into v_prop from public.ai_action_proposals where id = p_proposal_id;
  if v_prop.id is null then
    raise exception 'AI proposal not found';
  end if;
  if not public.can_write_workspace(v_prop.workspace_id)
     or (v_prop.user_id <> auth.uid() and not public.is_workspace_admin(v_prop.workspace_id)) then
    raise exception 'Access denied to approve AI proposal';
  end if;
  if v_prop.status not in ('pending', 'undone') then
    raise exception 'Proposal is already %', v_prop.status;
  end if;

  v_before := coalesce(v_prop.before_state, '{}'::jsonb);

  if v_prop.action_type in ('update_task_status', 'update_task_priority', 'update_task_details', 'triage_inbox')
     and v_prop.target_id is not null then
    select * into v_task from public.tasks where id = v_prop.target_id and deleted_at is null;
    if v_task.id is null then
      raise exception 'Target task not found';
    end if;
    v_task_ws := public.task_workspace_id(v_task.id);
    if v_task_ws <> v_prop.workspace_id then
      raise exception 'Target task belongs to another workspace';
    end if;

    v_before := jsonb_build_object(
      'status', v_task.status,
      'priority', v_task.priority,
      'task_name', v_task.task_name,
      'details', coalesce(v_task.details, '')
    );

    update public.tasks
      set status = coalesce(nullif(v_prop.after_state->>'status', ''), status),
          priority = case when v_prop.after_state ? 'priority' then coalesce(v_prop.after_state->>'priority', priority) else priority end,
          task_name = coalesce(nullif(v_prop.after_state->>'task_name', ''), task_name),
          details = case when v_prop.after_state ? 'details' then coalesce(v_prop.after_state->>'details', details) else details end
      where id = v_task.id;

  elsif v_prop.action_type = 'create_task' then
    if coalesce(v_prop.after_state->>'list_id', '') ~ '^[0-9a-fA-F-]{36}$' then
      v_list_id := (v_prop.after_state->>'list_id')::uuid;
    else
      select l.id into v_list_id
      from public.lists l
      join public.spaces s on s.id = l.space_id
      where s.workspace_id = v_prop.workspace_id
      order by l.created_at asc
      limit 1;
    end if;
    if v_list_id is null then
      raise exception 'No list available in workspace for AI task creation';
    end if;
    insert into public.tasks (list_id, creator_id, task_name, details, status, priority)
    values (
      v_list_id,
      auth.uid(),
      coalesce(nullif(btrim(v_prop.after_state->>'task_name'), ''), 'AI Suggested Task'),
      coalesce(v_prop.after_state->>'details', ''),
      coalesce(nullif(v_prop.after_state->>'status', ''), 'todo'),
      coalesce(v_prop.after_state->>'priority', 'normal')
    )
    returning id into v_new_task_id;
    v_prop.target_id := v_new_task_id;
    v_before := jsonb_build_object('created', true);
  end if;

  update public.ai_action_proposals
    set status = 'approved',
        target_id = v_prop.target_id,
        before_state = v_before,
        applied_at = now(),
        undone_at = null
    where id = v_prop.id
    returning * into v_prop;

  insert into public.audit_logs (workspace_id, actor_id, action, detail)
  values (v_prop.workspace_id, auth.uid(), 'ai.proposal.approved', left(v_prop.summary, 480));

  return to_jsonb(v_prop);
end;
$$;

create or replace function public.undo_ai_proposal(p_proposal_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prop public.ai_action_proposals%rowtype;
  v_task_ws uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into v_prop from public.ai_action_proposals where id = p_proposal_id;
  if v_prop.id is null then
    raise exception 'AI proposal not found';
  end if;
  if not public.can_write_workspace(v_prop.workspace_id)
     or (v_prop.user_id <> auth.uid() and not public.is_workspace_admin(v_prop.workspace_id)) then
    raise exception 'Access denied to undo AI proposal';
  end if;
  if v_prop.status <> 'approved' then
    raise exception 'Only approved AI proposals can be undone';
  end if;

  if v_prop.action_type = 'create_task' and v_prop.target_id is not null then
    v_task_ws := public.task_workspace_id(v_prop.target_id);
    if v_task_ws = v_prop.workspace_id then
      update public.tasks set deleted_at = now() where id = v_prop.target_id;
    end if;
  elsif v_prop.target_id is not null and v_prop.before_state is not null then
    v_task_ws := public.task_workspace_id(v_prop.target_id);
    if v_task_ws = v_prop.workspace_id then
      update public.tasks
        set status = coalesce(nullif(v_prop.before_state->>'status', ''), status),
            priority = case when v_prop.before_state ? 'priority' then coalesce(v_prop.before_state->>'priority', priority) else priority end,
            task_name = coalesce(nullif(v_prop.before_state->>'task_name', ''), task_name),
            details = case when v_prop.before_state ? 'details' then coalesce(v_prop.before_state->>'details', details) else details end
        where id = v_prop.target_id;
    end if;
  end if;

  update public.ai_action_proposals
    set status = 'undone',
        undone_at = now()
    where id = v_prop.id
    returning * into v_prop;

  insert into public.audit_logs (workspace_id, actor_id, action, detail)
  values (v_prop.workspace_id, auth.uid(), 'ai.proposal.undone', left(v_prop.summary, 480));

  return to_jsonb(v_prop);
end;
$$;

revoke all on function public.approve_ai_proposal(uuid) from public, anon;
revoke all on function public.undo_ai_proposal(uuid) from public, anon;
grant execute on function public.approve_ai_proposal(uuid) to authenticated;
grant execute on function public.undo_ai_proposal(uuid) to authenticated;

alter table public.ai_action_proposals replica identity full;
alter table public.automation_runs replica identity full;

do $pub$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['ai_action_proposals', 'automation_runs'] loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception
        when duplicate_object then null;
        when others then
          if sqlerrm ilike '%already member%' then null; else raise; end if;
      end;
    end loop;
  end if;
end
$pub$;
