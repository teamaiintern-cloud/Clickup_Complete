-- 0022_fix_whiteboard_sanitize_trigger.sql
-- Run whiteboard_items sanitize trigger as SECURITY DEFINER so authenticated
-- callers do not need direct EXECUTE on public.sanitize_rich_text(text).

create or replace function public.sanitize_whiteboard_item()
returns trigger
language plpgsql
security definer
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
