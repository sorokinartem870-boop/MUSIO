-- Create group conversations through a narrowly scoped authenticated RPC.
create or replace function public.create_group_conversation(group_title text, member_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  new_id uuid;
  clean_title text := nullif(btrim(group_title), '');
  selected_ids uuid[];
begin
  if me is null then raise exception 'Authentication required'; end if;
  if clean_title is null or char_length(clean_title) > 60 then
    raise exception 'Название группы должно быть от 1 до 60 символов';
  end if;
  select coalesce(array_agg(distinct x), '{}'::uuid[]) into selected_ids
  from unnest(coalesce(member_ids, '{}'::uuid[])) as x
  where x is not null and x <> me;
  if cardinality(selected_ids) < 1 then
    raise exception 'Добавь хотя бы одного участника';
  end if;
  if cardinality(selected_ids) > 49 then
    raise exception 'В группе может быть не больше 50 участников вместе с тобой';
  end if;
  if (select count(*) from public.profiles p where p.id = any(selected_ids)) <> cardinality(selected_ids) then
    raise exception 'Один из выбранных пользователей больше недоступен';
  end if;
  insert into public.conversations(created_by, is_group, title)
  values(me, true, clean_title) returning id into new_id;
  insert into public.conversation_members(conversation_id, user_id)
  select new_id, x from unnest(array_append(selected_ids, me)) as x;
  return new_id;
end;
$$;
revoke all on function public.create_group_conversation(text, uuid[]) from public, anon;
grant execute on function public.create_group_conversation(text, uuid[]) to authenticated;
