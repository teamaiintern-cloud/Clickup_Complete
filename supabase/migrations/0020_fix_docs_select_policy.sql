-- 0020_fix_docs_select_policy.sql
-- Allow the doc creator to pass docs_select inline during INSERT ... RETURNING *
-- without hitting STABLE SECURITY DEFINER snapshot visibility on the new row.
-- No USING (true).

drop policy if exists docs_select on public.docs;
create policy docs_select on public.docs
  for select to authenticated
  using (
    created_by = auth.uid()
    or public.doc_access_level(id) is not null
  );
