-- 0038_phase5_audit_cascade_fix.sql
-- Safely ignore foreign_key_violation in record_security_audit() when a parent
-- workspace is cascade-deleted (child rows fire AFTER DELETE after workspace removal).

create or replace function public.record_security_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_action text;
  v_detail text;
  v_meta jsonb := '{}'::jsonb;
begin
  if tg_table_name = 'workspace_members' then
    v_ws := coalesce(new.workspace_id, old.workspace_id);
    if tg_op = 'INSERT' then
      v_action := 'member.added';
      v_detail := 'Role: ' || coalesce(new.role, 'MEMBER');
      v_meta := jsonb_build_object('user_id', new.user_id, 'role', new.role);
    elsif tg_op = 'UPDATE' then
      if new.role is not distinct from old.role and new.custom_role_id is not distinct from old.custom_role_id then
        return new;
      end if;
      v_action := 'member.role_updated';
      v_detail := coalesce(old.role, '') || ' -> ' || coalesce(new.role, '');
      v_meta := jsonb_build_object('user_id', new.user_id, 'old_role', old.role, 'new_role', new.role, 'custom_role_id', new.custom_role_id);
    elsif tg_op = 'DELETE' then
      v_action := 'member.removed';
      v_detail := 'Removed member (' || coalesce(old.role, '') || ')';
      v_meta := jsonb_build_object('user_id', old.user_id, 'role', old.role);
    end if;

  elsif tg_table_name = 'custom_roles' then
    v_ws := coalesce(new.workspace_id, old.workspace_id);
    v_action := 'role.' || lower(tg_op);
    v_detail := 'Custom role: ' || coalesce(new.name, old.name, '');
    v_meta := jsonb_build_object('role_id', coalesce(new.id, old.id));

  elsif tg_table_name = 'guest_permissions' then
    v_ws := coalesce(new.workspace_id, old.workspace_id);
    v_action := 'guest_permission.' || lower(tg_op);
    v_detail := coalesce(new.entity_type, old.entity_type) || ' (' || coalesce(new.permission_level, old.permission_level) || ')';
    v_meta := jsonb_build_object('user_id', coalesce(new.user_id, old.user_id), 'entity_id', coalesce(new.entity_id, old.entity_id));

  elsif tg_table_name = 'timesheets' then
    v_ws := new.workspace_id;
    if new.status is not distinct from old.status then
      return new;
    end if;
    v_action := 'timesheet.' || new.status;
    v_detail := 'Week ' || new.week_start::text || ' -> ' || new.status;
    v_meta := jsonb_build_object('timesheet_id', new.id, 'user_id', new.user_id, 'status', new.status);

  elsif tg_table_name = 'automations' then
    v_ws := coalesce(new.workspace_id, old.workspace_id);
    v_action := 'automation.' || lower(tg_op);
    v_detail := coalesce(new.name, old.name, '');
    v_meta := jsonb_build_object('automation_id', coalesce(new.id, old.id));
  end if;

  if v_ws is not null and v_action is not null then
    begin
      insert into public.audit_logs (workspace_id, actor_id, action, detail, metadata)
      values (v_ws, auth.uid(), left(v_action, 80), left(coalesce(v_detail, ''), 500), v_meta);
    exception
      when foreign_key_violation then
        -- Parent workspace is being cascade-deleted; skip audit insert.
        null;
    end;
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
