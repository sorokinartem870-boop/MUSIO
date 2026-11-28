-- MUSIO compatibility layer for the vendored Luma messenger.
-- Additive only: keeps existing MUSIO Auth, profiles, conversations and messages.
-- Review and apply to a development database before production.

alter table public.profiles
  add column if not exists bio text not null default '',
  add column if not exists last_seen timestamptz not null default now();

alter table public.conversations
  add column if not exists kind text not null default 'direct',
  add column if not exists description text,
  add column if not exists avatar_url text,
  add column if not exists invite_code text,
  add column if not exists is_public boolean not null default false,
  add column if not exists disappearing_seconds integer;

update public.conversations
set kind = case when is_group then 'group' else 'direct' end
where kind is null or kind = 'direct' and is_group;

do $$
begin
  if not exists (select 1 from pg_constraint where conname='conversations_kind_check' and conrelid='public.conversations'::regclass) then
    alter table public.conversations add constraint conversations_kind_check
      check (kind in ('direct','group','channel','saved'));
  end if;
  if not exists (select 1 from pg_constraint where conname='conversations_disappearing_seconds_check' and conrelid='public.conversations'::regclass) then
    alter table public.conversations add constraint conversations_disappearing_seconds_check
      check (disappearing_seconds is null or disappearing_seconds in (86400,604800,7776000));
  end if;
  if not exists (select 1 from pg_constraint where conname='conversations_invite_code_key' and conrelid='public.conversations'::regclass) then
    alter table public.conversations add constraint conversations_invite_code_key unique (invite_code);
  end if;
end $$;

create or replace function public.sync_musio_conversation_kind()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.is_group then
      new.kind := 'group';
    else
      new.is_group := new.kind in ('group','channel');
    end if;
  elsif new.is_group is distinct from old.is_group and new.kind is not distinct from old.kind then
    new.kind := case when new.is_group then 'group' else 'direct' end;
  elsif new.kind is distinct from old.kind then
    new.is_group := new.kind in ('group','channel');
  end if;
  return new;
end;
$$;
revoke all on function public.sync_musio_conversation_kind() from public, anon, authenticated;
drop trigger if exists sync_musio_conversation_kind on public.conversations;
create trigger sync_musio_conversation_kind
before insert or update of kind,is_group on public.conversations
for each row execute function public.sync_musio_conversation_kind();

alter table public.conversation_members
  add column if not exists role text not null default 'member',
  add column if not exists pinned boolean not null default false,
  add column if not exists archived boolean not null default false,
  add column if not exists muted_until timestamptz,
  add column if not exists cleared_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname='conversation_members_role_check' and conrelid='public.conversation_members'::regclass) then
    alter table public.conversation_members add constraint conversation_members_role_check
      check (role in ('owner','admin','member','subscriber'));
  end if;
  if not exists (select 1 from pg_constraint where conname='conversation_members_user_profile_fkey' and conrelid='public.conversation_members'::regclass) then
    alter table public.conversation_members add constraint conversation_members_user_profile_fkey
      foreign key (user_id) references public.profiles(id) on delete cascade;
  end if;
end $$;

update public.conversation_members cm
set role = case when c.created_by = cm.user_id then 'owner' else 'member' end
from public.conversations c
where c.id = cm.conversation_id and cm.role = 'member';

create or replace function public.set_musio_membership_role()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.role = 'member' and exists (
    select 1 from public.conversations c
    where c.id = new.conversation_id and c.created_by = new.user_id
  ) then
    new.role := 'owner';
  end if;
  return new;
end;
$$;
revoke all on function public.set_musio_membership_role() from public, anon, authenticated;
drop trigger if exists set_musio_membership_role on public.conversation_members;
create trigger set_musio_membership_role
before insert on public.conversation_members
for each row execute function public.set_musio_membership_role();

alter table public.messages
  add column if not exists kind text not null default 'text',
  add column if not exists metadata jsonb not null default '{}'::jsonb,
  add column if not exists reply_to uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname='messages_kind_check' and conrelid='public.messages'::regclass) then
    alter table public.messages add constraint messages_kind_check
      check (kind in ('text','image','video','audio','voice','file','location','contact','system','call'));
  end if;
  if not exists (select 1 from pg_constraint where conname='messages_reply_to_fkey' and conrelid='public.messages'::regclass) then
    alter table public.messages add constraint messages_reply_to_fkey
      foreign key (reply_to) references public.messages(id) on delete set null;
  end if;
end $$;

update public.messages
set kind = case
  when message_type = 'image' then 'image'
  when message_type = 'video' or message_type = 'video_note' then 'video'
  when message_type = 'audio' then 'audio'
  when message_type = 'file' then 'file'
  when message_type = 'call' then 'call'
  else 'text'
end
where kind = 'text' and message_type <> 'text';

create or replace function public.sync_musio_message_compatibility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind is null then new.kind := 'text'; end if;
  new.message_type := case
    when new.kind = 'image' then 'image'
    when new.kind = 'video' then 'video'
    when new.kind in ('audio','voice') then 'audio'
    when new.kind = 'file' then 'file'
    when new.kind = 'call' then 'call'
    else 'text'
  end;
  if new.metadata ? 'path' then
    new.media_path := nullif(new.metadata->>'path','');
  elsif new.media_path is not null then
    new.metadata := new.metadata || jsonb_build_object('path',new.media_path);
  end if;
  if new.metadata ? 'mimeType' then new.media_mime_type := new.metadata->>'mimeType'; end if;
  if new.metadata ? 'fileName' then new.media_file_name := new.metadata->>'fileName'; end if;
  if new.metadata ? 'duration' then
    begin new.media_duration_seconds := greatest(0,least(3600,(new.metadata->>'duration')::integer));
    exception when others then null; end;
  end if;
  return new;
end;
$$;
revoke all on function public.sync_musio_message_compatibility() from public, anon, authenticated;
drop trigger if exists sync_musio_message_compatibility on public.messages;
create trigger sync_musio_message_compatibility
before insert or update of kind,metadata,media_path,media_mime_type,media_file_name,media_duration_seconds on public.messages
for each row execute function public.sync_musio_message_compatibility();

create or replace function public.touch_conversation_after_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.conversations set updated_at = now() where id = new.conversation_id;
  return new;
end;
$$;
revoke all on function public.touch_conversation_after_message() from public, anon, authenticated;
drop trigger if exists touch_conversation_after_message on public.messages;
create trigger touch_conversation_after_message
after insert on public.messages
for each row execute function public.touch_conversation_after_message();

create table if not exists public.message_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id,user_id,emoji)
);

create table if not exists public.message_hidden (
  user_id uuid not null references public.profiles(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id,message_id)
);

create table if not exists public.starred_messages (
  user_id uuid not null references public.profiles(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  starred_at timestamptz not null default now(),
  primary key (user_id,message_id)
);

create table if not exists public.call_sessions (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  started_by uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('voice','video')),
  state text not null default 'ringing' check (state in ('ringing','active','ended','declined','missed')),
  started_at timestamptz not null default now(),
  answered_at timestamptz,
  ended_at timestamptz
);

create table if not exists public.call_signals (
  id bigint generated always as identity primary key,
  call_id uuid not null references public.call_sessions(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid references public.profiles(id) on delete cascade,
  signal_type text not null check (signal_type in ('offer','answer','ice','hangup')),
  payload jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.poll_votes (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  option_index integer not null check (option_index >= 0),
  created_at timestamptz not null default now(),
  primary key (message_id,user_id,option_index)
);

create index if not exists message_reactions_message_idx on public.message_reactions(message_id);
create index if not exists call_sessions_conversation_started_idx on public.call_sessions(conversation_id,started_at desc);
create index if not exists call_signals_call_created_idx on public.call_signals(call_id,created_at);
create index if not exists poll_votes_message_idx on public.poll_votes(message_id);

alter table public.message_reactions enable row level security;
alter table public.message_hidden enable row level security;
alter table public.starred_messages enable row level security;
alter table public.call_sessions enable row level security;
alter table public.call_signals enable row level security;
alter table public.poll_votes enable row level security;

-- Postgres Changes subscriptions only receive events from tables in the
-- supabase_realtime publication. Add the new messenger event tables once.
do $$
declare table_name text;
begin
  foreach table_name in array array['message_reactions','call_sessions','call_signals','poll_votes']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = table_name
    ) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end $$;

drop policy if exists "Profiles are publicly readable" on public.profiles;
create policy "Visible profiles are readable by authenticated users"
on public.profiles for select to authenticated
using (id = (select auth.uid()) or profile_visibility = 'everyone');

drop policy if exists "Users can leave own conversations" on public.conversation_members;
create policy "Users can leave own conversations"
on public.conversation_members for delete to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "Luma members read reactions" on public.message_reactions;
create policy "Luma members read reactions"
on public.message_reactions for select to authenticated
using (exists(select 1 from public.messages m where m.id=message_id and public.is_conversation_member(m.conversation_id)));
drop policy if exists "Luma users add reactions" on public.message_reactions;
create policy "Luma users add reactions"
on public.message_reactions for insert to authenticated
with check (user_id=(select auth.uid()) and exists(select 1 from public.messages m where m.id=message_id and public.is_conversation_member(m.conversation_id)));
drop policy if exists "Luma users remove reactions" on public.message_reactions;
create policy "Luma users remove reactions"
on public.message_reactions for delete to authenticated
using (user_id=(select auth.uid()) and exists(select 1 from public.messages m where m.id=message_id and public.is_conversation_member(m.conversation_id)));

drop policy if exists "Users read own hidden messages" on public.message_hidden;
create policy "Users read own hidden messages" on public.message_hidden for select to authenticated
using (user_id=(select auth.uid()));
drop policy if exists "Users hide own messages" on public.message_hidden;
create policy "Users hide own messages" on public.message_hidden for insert to authenticated
with check (user_id=(select auth.uid()) and exists(select 1 from public.messages m where m.id=message_id and public.is_conversation_member(m.conversation_id)));
drop policy if exists "Users unhide own messages" on public.message_hidden;
create policy "Users unhide own messages" on public.message_hidden for delete to authenticated
using (user_id=(select auth.uid()));

drop policy if exists "Users read own starred messages" on public.starred_messages;
create policy "Users read own starred messages" on public.starred_messages for select to authenticated
using (user_id=(select auth.uid()));
drop policy if exists "Users star messages in their chats" on public.starred_messages;
create policy "Users star messages in their chats" on public.starred_messages for insert to authenticated
with check (user_id=(select auth.uid()) and exists(select 1 from public.messages m where m.id=message_id and public.is_conversation_member(m.conversation_id)));
drop policy if exists "Users unstar own messages" on public.starred_messages;
create policy "Users unstar own messages" on public.starred_messages for delete to authenticated
using (user_id=(select auth.uid()));

drop policy if exists "Members read call sessions" on public.call_sessions;
create policy "Members read call sessions" on public.call_sessions for select to authenticated
using (
  public.is_conversation_member(conversation_id)
  and exists(select 1 from public.conversations c where c.id=conversation_id and c.is_group=false)
);
drop policy if exists "Members start calls" on public.call_sessions;
create policy "Members start calls" on public.call_sessions for insert to authenticated
with check (
  started_by=(select auth.uid())
  and public.is_conversation_member(conversation_id)
  and exists(select 1 from public.conversations c where c.id=conversation_id and c.is_group=false)
);
drop policy if exists "Members update calls" on public.call_sessions;
create policy "Members update calls" on public.call_sessions for update to authenticated
using (
  public.is_conversation_member(conversation_id)
  and exists(select 1 from public.conversations c where c.id=conversation_id and c.is_group=false)
)
with check (
  public.is_conversation_member(conversation_id)
  and exists(select 1 from public.conversations c where c.id=conversation_id and c.is_group=false)
);

-- Call participants may change only the call state/timestamps, never reassign
-- a call to another conversation or impersonate its initiator.
create or replace function public.guard_musio_call_session_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.conversation_id is distinct from old.conversation_id
     or new.started_by is distinct from old.started_by
     or new.kind is distinct from old.kind
     or new.started_at is distinct from old.started_at then
    raise exception 'Call identity fields are immutable';
  end if;

  if old.state = 'ringing' then
    if new.state not in ('ringing','active','declined','missed','ended') then
      raise exception 'Invalid call state transition';
    end if;
  elsif old.state = 'active' then
    if new.state not in ('active','ended') then
      raise exception 'Invalid call state transition';
    end if;
  elsif new.state is distinct from old.state then
    raise exception 'Finished calls cannot change state';
  end if;

  if new.state = 'active' and new.answered_at is null then
    raise exception 'An active call requires answered_at';
  end if;
  if new.state in ('ended','declined','missed') and new.ended_at is null then
    new.ended_at := now();
  end if;
  return new;
end;
$$;
revoke all on function public.guard_musio_call_session_update() from public, anon, authenticated;
drop trigger if exists guard_musio_call_session_update on public.call_sessions;
create trigger guard_musio_call_session_update
before update on public.call_sessions
for each row execute function public.guard_musio_call_session_update();

drop policy if exists "Members read call signals" on public.call_signals;
create policy "Members read call signals" on public.call_signals for select to authenticated
using (exists(select 1 from public.call_sessions c join public.conversations cv on cv.id=c.conversation_id where c.id=call_id and cv.is_group=false and public.is_conversation_member(c.conversation_id)));
drop policy if exists "Members send call signals" on public.call_signals;
create policy "Members send call signals" on public.call_signals for insert to authenticated
with check (sender_id=(select auth.uid()) and exists(select 1 from public.call_sessions c join public.conversations cv on cv.id=c.conversation_id where c.id=call_id and cv.is_group=false and public.is_conversation_member(c.conversation_id)));
drop policy if exists "Users clear own call signals" on public.call_signals;
create policy "Users clear own call signals" on public.call_signals for delete to authenticated
using (sender_id=(select auth.uid()) or recipient_id=(select auth.uid()));

drop policy if exists "Members read poll votes" on public.poll_votes;
create policy "Members read poll votes" on public.poll_votes for select to authenticated
using (exists(select 1 from public.messages m where m.id=message_id and public.is_conversation_member(m.conversation_id)));
drop policy if exists "Users cast own poll votes" on public.poll_votes;
create policy "Users cast own poll votes" on public.poll_votes for insert to authenticated
with check (
  user_id=(select auth.uid())
  and exists(
    select 1
    from public.messages m
    where m.id=message_id
      and public.is_conversation_member(m.conversation_id)
      and m.metadata ? 'poll'
      and case
        when jsonb_typeof(m.metadata->'poll'->'options') = 'array'
          then option_index < jsonb_array_length(m.metadata->'poll'->'options')
        else false
      end
      and coalesce((m.metadata->'poll'->>'closed')::boolean,false) = false
  )
);
drop policy if exists "Users change own poll votes" on public.poll_votes;
create policy "Users change own poll votes" on public.poll_votes for delete to authenticated
using (user_id=(select auth.uid()) and exists(select 1 from public.messages m where m.id=message_id and public.is_conversation_member(m.conversation_id)));

-- Internal authorization and auth-trigger functions must not be callable
-- through the public Data API by anonymous clients.
revoke all on function public.is_conversation_member(uuid,uuid) from public, anon;
grant execute on function public.is_conversation_member(uuid,uuid) to authenticated;
revoke all on function public.handle_new_musio_user() from public, anon, authenticated;

grant select,insert,delete on public.message_reactions to authenticated;
grant select,insert,delete on public.message_hidden to authenticated;
grant select,insert,delete on public.starred_messages to authenticated;
grant select,insert,update on public.call_sessions to authenticated;
grant select,insert,delete on public.call_signals to authenticated;
grant select,insert,delete on public.poll_votes to authenticated;
grant update (body,edited_at,deleted_at,metadata,kind,reply_to) on public.messages to authenticated;

create or replace function public.create_direct_conversation(other_user uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  existing_id uuid;
  new_id uuid;
begin
  if me is null then raise exception 'Authentication required'; end if;
  if other_user is null or other_user=me then raise exception 'Choose another user'; end if;
  if not exists(select 1 from public.profiles where id=other_user and profile_visibility='everyone') then
    raise exception 'User not found or profile is private';
  end if;
  select c.id into existing_id
  from public.conversations c
  where c.is_group=false
    and exists(select 1 from public.conversation_members a where a.conversation_id=c.id and a.user_id=me)
    and exists(select 1 from public.conversation_members b where b.conversation_id=c.id and b.user_id=other_user)
    and (select count(*) from public.conversation_members x where x.conversation_id=c.id)=2
  limit 1;
  if existing_id is not null then return existing_id; end if;
  insert into public.conversations(created_by,is_group) values(me,false) returning id into new_id;
  insert into public.conversation_members(conversation_id,user_id) values(new_id,me),(new_id,other_user);
  return new_id;
end;
$$;
revoke all on function public.create_direct_conversation(uuid) from public,anon;
grant execute on function public.create_direct_conversation(uuid) to authenticated;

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
  if clean_title is null or char_length(clean_title)>60 then
    raise exception 'Название группы должно быть от 1 до 60 символов';
  end if;
  select coalesce(array_agg(distinct x), '{}'::uuid[]) into selected_ids
  from unnest(coalesce(member_ids, '{}'::uuid[])) as x
  where x is not null and x <> me;
  if cardinality(selected_ids)<1 then raise exception 'Добавь хотя бы одного участника'; end if;
  if cardinality(selected_ids)>49 then raise exception 'В группе может быть не больше 50 участников вместе с тобой'; end if;
  if (select count(*) from public.profiles p where p.id=any(selected_ids) and p.profile_visibility='everyone') <> cardinality(selected_ids) then
    raise exception 'Один из выбранных пользователей недоступен';
  end if;
  insert into public.conversations(created_by,is_group,title) values(me,true,clean_title) returning id into new_id;
  insert into public.conversation_members(conversation_id,user_id)
  select new_id,x from unnest(array_append(selected_ids,me)) as x;
  return new_id;
end;
$$;
revoke all on function public.create_group_conversation(text,uuid[]) from public,anon;
grant execute on function public.create_group_conversation(text,uuid[]) to authenticated;

do $$
begin
  begin alter publication supabase_realtime add table public.message_reactions;
  exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.call_sessions;
  exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.call_signals;
  exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.poll_votes;
  exception when duplicate_object then null; end;
end $$;


create or replace function public.set_disappearing_messages(target_conversation uuid,timer_seconds integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Authentication required'; end if;
  if timer_seconds is not null and timer_seconds not in (86400,604800,7776000) then
    raise exception 'Unsupported disappearing-message interval';
  end if;
  if not exists (
    select 1 from public.conversation_members
    where conversation_id=target_conversation and user_id=me
  ) then raise exception 'Conversation membership required'; end if;
  update public.conversations
  set disappearing_seconds=timer_seconds
  where id=target_conversation;
  if not found then raise exception 'Conversation not found'; end if;
end;
$$;
revoke all on function public.set_disappearing_messages(uuid,integer) from public,anon;
grant execute on function public.set_disappearing_messages(uuid,integer) to authenticated;


-- Restrict typing Presence to members of the conversation named by the topic.
-- The client joins `typing:<conversation UUID>` as a private channel.
drop policy if exists "MUSIO members can receive typing presence" on realtime.messages;
create policy "MUSIO members can receive typing presence"
on realtime.messages for select to authenticated
using (
  extension = 'presence'
  and exists (
    select 1
    from public.conversation_members cm
    where cm.user_id = (select auth.uid())
      and cm.conversation_id = case
        when split_part((select realtime.topic()), ':', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then split_part((select realtime.topic()), ':', 2)::uuid
        else null
      end
  )
);

drop policy if exists "MUSIO members can publish typing presence" on realtime.messages;
create policy "MUSIO members can publish typing presence"
on realtime.messages for insert to authenticated
with check (
  extension = 'presence'
  and exists (
    select 1
    from public.conversation_members cm
    where cm.user_id = (select auth.uid())
      and cm.conversation_id = case
        when split_part((select realtime.topic()), ':', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then split_part((select realtime.topic()), ':', 2)::uuid
        else null
      end
  )
);
