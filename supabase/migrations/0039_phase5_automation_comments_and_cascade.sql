-- 0039_phase5_automation_comments_and_cascade.sql
-- 1. Fix automation 'comment' action to insert into public.comments (workspace_id, task_id, author_id, body_text, body_html).
-- 2. Allow Postgres cascade deletion (auth.uid() is null) in protect_timesheets_approval() and protect_approved_time().

create or replace function public.protect_timesheets_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if auth.uid() is null then
      return old;
    end if;
    if old.status = 'approved' and not public.is_workspace_admin(old.workspace_id) then
      raise exception 'Approved timesheets cannot be deleted';
    end if;
    return old;
  end if;

  if old.status = 'approved' and not public.is_workspace_admin(old.workspace_id) then
    raise exception 'Approved timesheets are locked and cannot be edited';
  end if;

  if new.status in ('approved', 'rejected')
     and new.status is distinct from old.status
     and not public.is_workspace_admin(new.workspace_id) then
    raise exception 'Only a workspace admin can approve or reject timesheets';
  end if;

  if new.status = 'submitted' and old.status is distinct from 'submitted' then
    new.submitted_at := coalesce(new.submitted_at, now());
  end if;

  if new.status in ('approved', 'rejected') and new.status is distinct from old.status then
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  end if;

  return new;
end;
$$;

create or replace function public.protect_approved_time()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_uid uuid;
  v_start timestamptz;
  v_ts_id uuid;
begin
  if coalesce(current_setting('clickup.timesheet_sync', true), '') = '1' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op = 'DELETE' then
    if auth.uid() is null then
      return old;
    end if;
    v_ws := old.workspace_id;
    v_uid := old.user_id;
    v_start := old.started_at;
    v_ts_id := old.timesheet_id;
    if old.status = 'approved' and not public.is_workspace_admin(v_ws) then
      raise exception 'Approved time entries cannot be deleted';
    end if;
    if not public.is_workspace_admin(v_ws) and exists (
      select 1 from public.timesheets ts
      where ts.workspace_id = v_ws
        and ts.user_id = v_uid
        and ts.status = 'approved'
        and (
          ts.id = v_ts_id
          or (v_start >= (ts.week_start::timestamp at time zone 'UTC')
              and v_start < ((ts.week_start + 7)::timestamp at time zone 'UTC'))
        )
    ) then
      raise exception 'Time entry belongs to an approved timesheet and is locked';
    end if;
    return old;
  end if;

  v_ws := new.workspace_id;
  v_uid := new.user_id;
  v_start := new.started_at;
  v_ts_id := new.timesheet_id;

  if tg_op = 'UPDATE' then
    if old.status = 'approved' and not public.is_workspace_admin(old.workspace_id) then
      raise exception 'Approved time entries cannot be edited';
    end if;
    if new.status = 'approved' and not public.is_workspace_admin(new.workspace_id) then
      raise exception 'Only an admin can approve time';
    end if;
    if new.status = 'rejected' and old.status is distinct from 'rejected' and not public.is_workspace_admin(new.workspace_id) then
      raise exception 'Only an admin can reject time';
    end if;
  end if;

  if not public.is_workspace_admin(v_ws) and exists (
    select 1 from public.timesheets ts
    where ts.workspace_id = v_ws
      and ts.user_id = v_uid
      and ts.status = 'approved'
      and (
        ts.id = v_ts_id
        or (v_start >= (ts.week_start::timestamp at time zone 'UTC')
            and v_start < ((ts.week_start + 7)::timestamp at time zone 'UTC'))
      )
  ) then
    raise exception 'Week timesheet is already approved and locked';
  end if;

  return new;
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
  v_comment_body text;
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
        v_comment_body := left(btrim(v_action->>'body'), 4000);
        insert into public.comments (workspace_id, task_id, author_id, body_text, body_html)
        values (v_ws, new.id, v_actor, v_comment_body, '<p>' || replace(replace(v_comment_body, '<', '&lt;'), '>', '&gt;') || '</p>');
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
