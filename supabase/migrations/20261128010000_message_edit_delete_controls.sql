grant update (body, edited_at, deleted_at) on public.messages to authenticated;

drop policy if exists "Authors can edit or remove their own messages" on public.messages;
create policy "Authors can edit or remove their own messages"
on public.messages
for update
to authenticated
using (
  sender_id = (select auth.uid())
  and deleted_at is null
  and exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = messages.conversation_id
      and cm.user_id = (select auth.uid())
  )
)
with check (
  sender_id = (select auth.uid())
  and exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = messages.conversation_id
      and cm.user_id = (select auth.uid())
  )
);

create or replace function public.guard_message_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.deleted_at is not null then
    raise exception 'Deleted messages cannot be changed';
  end if;
  if new.deleted_at is distinct from old.deleted_at and new.deleted_at is not null then
    new.body := 'Сообщение удалено';
    new.edited_at := old.edited_at;
    return new;
  end if;
  if new.body is distinct from old.body then
    new.edited_at := now();
  else
    new.edited_at := old.edited_at;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_message_mutation() from public, anon, authenticated;

drop trigger if exists guard_message_mutation on public.messages;
create trigger guard_message_mutation
before update on public.messages
for each row execute function public.guard_message_mutation();
