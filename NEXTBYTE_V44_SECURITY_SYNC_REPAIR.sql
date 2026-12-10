-- NEXTBYTE V44 additive repair for whiteboard policy recursion, room creation
-- policy overlap, and offline mutation idempotency.
--
-- Review against the live schema and test in staging before production.
-- This migration preserves existing application rows and does not drop unknown
-- policies, change Storage buckets, or alter user/workspace records.

begin;

do $$
begin
  if to_regclass('public.study_room_messages') is null
     or to_regclass('public.study_room_board_events') is null
     or to_regclass('public.study_room_boards') is null
     or to_regclass('public.study_rooms') is null then
    raise exception 'Missing NEXTBYTE room tables. Verify the V41 room schema before applying this migration.';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'study_room_messages'
      and column_name = 'user_id' and data_type = 'uuid'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'study_room_board_events'
      and column_name = 'user_id' and data_type = 'uuid'
  ) then
    raise exception 'Expected user_id uuid columns are missing. Stop and compare the live room schema.';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'study_rooms'
      and column_name = 'owner_id' and data_type = 'uuid'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'study_rooms'
      and column_name = 'room_type'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'study_rooms'
      and column_name = 'is_discoverable'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'study_rooms'
      and column_name = 'invite_code'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'study_rooms'
      and column_name = 'max_capacity'
  ) then
    raise exception 'Study Room visibility columns are missing. Apply/review the existing visibility migration first.';
  end if;

  if not exists (
    select 1 from pg_class
    where oid = 'public.study_rooms'::regclass and relrowsecurity
  ) or not exists (
    select 1 from pg_class
    where oid = 'public.study_room_board_events'::regclass and relrowsecurity
  ) then
    raise exception 'RLS must already be enabled on study_rooms and study_room_board_events. Stop and review the live policies.';
  end if;
end;
$$;

alter table public.study_room_messages
  add column if not exists client_mutation_id uuid;
alter table public.study_room_board_events
  add column if not exists client_mutation_id uuid;

do $$
begin
  if exists (
    select 1
      from public.study_room_messages
     where client_mutation_id is not null
     group by user_id, client_mutation_id
    having count(*) > 1
  ) then
    raise exception 'Duplicate message client_mutation_id values already exist. Resolve them after backup before creating the unique index.';
  end if;

  if exists (
    select 1
      from public.study_room_board_events
     where client_mutation_id is not null
     group by user_id, client_mutation_id
    having count(*) > 1
  ) then
    raise exception 'Duplicate whiteboard client_mutation_id values already exist. Resolve them after backup before creating the unique index.';
  end if;
end;
$$;

create unique index if not exists study_room_messages_user_client_mutation_uidx
  on public.study_room_messages (user_id, client_mutation_id);
create unique index if not exists study_room_board_events_user_client_mutation_uidx
  on public.study_room_board_events (user_id, client_mutation_id);

-- A definer-owned read avoids querying the RLS-protected event table from its
-- own INSERT policy. The authenticated caller remains bound to their own UID.
create or replace function public.nb_user_owns_whiteboard_undo_target(
  p_target_event_id text,
  p_room_id uuid,
  p_board_id uuid,
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
     and p_user_id = (select auth.uid())
     and p_target_event_id is not null
     and exists (
       select 1
         from public.study_room_board_events as target
        where target.id::text = p_target_event_id
          and target.room_id = p_room_id
          and target.board_id = p_board_id
          and target.user_id = (select auth.uid())
          and target.event_type in ('stroke', 'clear')
     );
$$;

revoke all on function public.nb_user_owns_whiteboard_undo_target(text, uuid, uuid, uuid)
  from public, anon;
grant execute on function public.nb_user_owns_whiteboard_undo_target(text, uuid, uuid, uuid)
  to authenticated;

-- Keep a permissive insert policy so PostgreSQL's permissive-policy gate is
-- satisfied. The restrictive validator below ANDs with every permissive rule.
drop policy if exists "NEXTBYTE members append own whiteboard events"
  on public.study_room_board_events;
create policy "NEXTBYTE members append own whiteboard events"
  on public.study_room_board_events
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (public.is_study_room_member(room_id) or public.is_study_room_owner(room_id))
    and exists (
      select 1
        from public.study_room_boards as board
       where board.id = study_room_board_events.board_id
         and board.room_id = study_room_board_events.room_id
    )
  );

-- AND with every permissive INSERT policy, preventing older permissive rules
-- from bypassing ownership, membership, board pairing, or undo/redo checks.
drop policy if exists "NEXTBYTE enforce whiteboard event validation V44"
  on public.study_room_board_events;
create policy "NEXTBYTE enforce whiteboard event validation V44"
  on public.study_room_board_events
  as restrictive
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (public.is_study_room_member(room_id) or public.is_study_room_owner(room_id))
    and exists (
      select 1
        from public.study_room_boards as board
       where board.id = study_room_board_events.board_id
         and board.room_id = study_room_board_events.room_id
    )
    and (
      event_type in ('stroke', 'clear')
      or (
        event_type in ('undo', 'redo')
        and public.nb_user_owns_whiteboard_undo_target(
          event_data ->> 'target_event_id',
          room_id,
          board_id,
          user_id
        )
      )
    )
  );

-- Keep the existing public/private creation contract even if older permissive
-- INSERT policies remain. This is intentionally a restrictive policy; it does
-- not delete or rewrite any of the live policy set.
drop policy if exists "NEXTBYTE enforce room creation boundary V44"
  on public.study_rooms;
create policy "NEXTBYTE enforce room creation boundary V44"
  on public.study_rooms
  as restrictive
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and (
      (
        room_type = 'private'
        and invite_code is null
        and is_discoverable is false
        and max_capacity = 1
      )
      or
      (
        room_type = 'public'
        and is_discoverable is true
        and max_capacity between 2 and 100
      )
    )
  );

comment on column public.study_room_messages.client_mutation_id is
  'Client idempotency key for queued offline room messages and file metadata.';
comment on column public.study_room_board_events.client_mutation_id is
  'Client idempotency key for queued offline whiteboard events.';

commit;

-- Verify after staging:
-- select table_name, column_name, data_type from information_schema.columns
-- where table_schema = 'public'
--   and table_name in ('study_room_messages','study_room_board_events')
--   and column_name = 'client_mutation_id';
-- select tablename, policyname, permissive, roles, cmd, qual, with_check
-- from pg_policies
-- where schemaname = 'public'
--   and tablename in ('study_rooms','study_room_board_events')
-- order by tablename, cmd, policyname;
-- select indexname, indexdef from pg_indexes
-- where schemaname = 'public'
--   and indexname in (
--     'study_room_messages_user_client_mutation_uidx',
--     'study_room_board_events_user_client_mutation_uidx'
--   );

-- Rollback (run only after staging review; does not delete existing rows):
-- drop policy if exists "NEXTBYTE enforce room creation boundary V44" on public.study_rooms;
-- drop policy if exists "NEXTBYTE enforce whiteboard event validation V44" on public.study_room_board_events;
-- drop policy if exists "NEXTBYTE members append own whiteboard events" on public.study_room_board_events;
-- drop function if exists public.nb_user_owns_whiteboard_undo_target(text, uuid, uuid, uuid);
-- drop index if exists public.study_room_messages_user_client_mutation_uidx;
-- drop index if exists public.study_room_board_events_user_client_mutation_uidx;
-- Keep client_mutation_id columns unless the staging team decides to remove them.
