-- Channel insert ... returning must succeed for the creator without calling the
-- stable read function, which cannot see the new row. No USING (true).

drop policy if exists chat_channels_select on public.chat_channels;
create policy chat_channels_select on public.chat_channels
  for select to authenticated
  using (
    public.chat_can_read(id)
    or (
      created_by = auth.uid()
      and workspace_id in (select public.current_workspace_ids())
      and not exists (
        select 1
        from public.chat_exclusions e
        where e.channel_id = id
          and e.user_id = auth.uid()
      )
    )
  );
