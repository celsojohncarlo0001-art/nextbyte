-- NEXTBYTE V41 profile synchronization and append-only whiteboard events.
-- Verified project schema supplied by the owner:
--   user_profiles(id, display_name, username, avatar_url, updated_at)
--   study_room_members(room_id, user_id, role, joined_at)
--   study_rooms(id, owner_id, ...)
--   study_room_boards(id, room_id, name, image_data, created_by, updated_by, ...)
--
-- This migration does not redefine existing room-membership helpers or alter
-- existing study_room_boards policies. Legacy image_data snapshots are retained
-- as the starting canvas; all new drawing actions are stored as immutable events.

begin;

do $$
begin
  if to_regclass('public.user_profiles') is null then
    raise exception 'Missing public.user_profiles. Expected a profile table keyed by id.';
  end if;
  if to_regclass('public.study_rooms') is null then
    raise exception 'Missing public.study_rooms. Run the NEXTBYTE Study Rooms setup first.';
  end if;
  if to_regclass('public.study_room_members') is null then
    raise exception 'Missing public.study_room_members. Run the NEXTBYTE Study Rooms setup first.';
  end if;
  if to_regclass('public.study_room_boards') is null then
    raise exception 'Missing public.study_room_boards. Run the existing NEXTBYTE whiteboards setup first.';
  end if;

  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'user_profiles'
       and column_name = 'id' and data_type = 'uuid'
  ) then
    raise exception 'Schema mismatch: public.user_profiles.id (uuid) is required; this migration does not use user_profiles.user_id.';
  end if;
  if not exists (
    select 1 from pg_index as i
     where i.indrelid = 'public.user_profiles'::regclass
       and i.indisunique and i.indisvalid and i.indpred is null
       and i.indnkeyatts = 1
       and i.indkey[0] = (
         select a.attnum from pg_attribute as a
          where a.attrelid = 'public.user_profiles'::regclass
            and a.attname = 'id' and not a.attisdropped
       )
  ) then
    raise exception 'Schema mismatch: public.user_profiles.id must have a single-column PRIMARY KEY or UNIQUE constraint for safe profile synchronization.';
  end if;
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'study_room_members'
       and column_name = 'user_id' and data_type = 'uuid'
  ) or not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'study_room_members'
       and column_name = 'room_id' and data_type = 'uuid'
  ) then
    raise exception 'Schema mismatch: public.study_room_members must use room_id and user_id (both uuid).';
  end if;
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'study_room_boards'
       and column_name = 'created_by' and data_type = 'uuid'
  ) or not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'study_room_boards'
       and column_name = 'updated_by' and data_type = 'uuid'
  ) then
    raise exception 'Schema mismatch: public.study_room_boards must use created_by and updated_by, not user_id.';
  end if;
end;
$$;

-- Only users who share a room with the target may read that target's profile.
-- SECURITY DEFINER is restricted to this boolean membership check. It never
-- returns profile data and requires a non-null authenticated UID.
create or replace function public.nb_can_read_roommate_profile(p_target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
     and p_target_user_id is not null
     and (
       p_target_user_id = (select auth.uid())
       or exists (
         select 1
           from public.study_room_members as viewer
           join public.study_room_members as target
             on target.room_id = viewer.room_id
          where viewer.user_id = (select auth.uid())
            and target.user_id = p_target_user_id
       )
     );
$$;

revoke all on function public.nb_can_read_roommate_profile(uuid) from public, anon;
grant execute on function public.nb_can_read_roommate_profile(uuid) to authenticated;

-- Profiles are read-only from the client. The Auth trigger below maintains
-- display fields; this prevents direct client writes to another user's profile.
alter table public.user_profiles enable row level security;
revoke all on table public.user_profiles from public, anon, authenticated;
grant select on table public.user_profiles to authenticated;

drop policy if exists "NEXTBYTE users read own or roommate profiles" on public.user_profiles;
create policy "NEXTBYTE users read own or roommate profiles"
  on public.user_profiles
  for select to authenticated
  using (public.nb_can_read_roommate_profile(id));

-- A restrictive boundary prevents any older permissive SELECT policy from
-- accidentally broadening profile visibility (permissive policies are ORed).
drop policy if exists "NEXTBYTE enforce roommate profile read boundary" on public.user_profiles;
create policy "NEXTBYTE enforce roommate profile read boundary"
  on public.user_profiles
  as restrictive
  for select to authenticated
  using (public.nb_can_read_roommate_profile(id));

-- Keep profile rows synchronized with Supabase Auth. Profile identity is
-- user_profiles.id = auth.users.id. Username is preserved if already present;
-- this trigger does not infer a globally unique username from display metadata.
create or replace function public.nb_sync_user_profile_from_auth()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_display_name text;
  v_metadata_display_name text;
  v_avatar_url text;
begin
  v_metadata_display_name := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'name'), '')
  );
  v_display_name := coalesce(
    v_metadata_display_name,
    nullif(btrim(split_part(coalesce(new.email, ''), '@', 1)), ''),
    'Member'
  );
  v_avatar_url := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'avatar_url'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'picture'), '')
  );

  insert into public.user_profiles (id, display_name, avatar_url, updated_at)
  values (new.id, v_display_name, v_avatar_url, now())
  on conflict (id) do update
    set display_name = coalesce(v_metadata_display_name, public.user_profiles.display_name, excluded.display_name),
        avatar_url = coalesce(v_avatar_url, public.user_profiles.avatar_url, excluded.avatar_url),
        updated_at = now();

  return new;
end;
$$;

revoke all on function public.nb_sync_user_profile_from_auth() from public, anon, authenticated;

drop trigger if exists nb_sync_user_profile_from_auth on auth.users;
create trigger nb_sync_user_profile_from_auth
  after insert or update of raw_user_meta_data, email on auth.users
  for each row execute function public.nb_sync_user_profile_from_auth();

-- Backfill existing Auth users without replacing an existing name, username,
-- or avatar. New rows receive a useful display-name fallback.
insert into public.user_profiles (id, display_name, avatar_url, updated_at)
select
  u.id,
  coalesce(
    nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
    nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(u.raw_user_meta_data ->> 'name'), ''),
    nullif(btrim(split_part(coalesce(u.email, ''), '@', 1)), ''),
    'Member'
  ),
  coalesce(
    nullif(btrim(u.raw_user_meta_data ->> 'avatar_url'), ''),
    nullif(btrim(u.raw_user_meta_data ->> 'picture'), '')
  ),
  now()
from auth.users as u
on conflict (id) do update
  set display_name = coalesce(public.user_profiles.display_name, excluded.display_name),
      avatar_url = coalesce(public.user_profiles.avatar_url, excluded.avatar_url),
      updated_at = now();

-- Append-only events. event_data contains a JSON object describing a vector
-- stroke, clear, undo, or redo action. UPDATE/DELETE are not granted.
create table if not exists public.study_room_board_events (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.study_rooms(id) on delete cascade,
  board_id uuid not null references public.study_room_boards(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (event_type in ('stroke', 'clear', 'undo', 'redo')),
  event_data jsonb not null default '{}'::jsonb check (jsonb_typeof(event_data) = 'object'),
  created_at timestamptz not null default now()
);

create index if not exists study_room_board_events_board_created_idx
  on public.study_room_board_events (board_id, created_at, id);
create index if not exists study_room_board_events_room_created_idx
  on public.study_room_board_events (room_id, created_at);

alter table public.study_room_board_events enable row level security;
revoke all on table public.study_room_board_events from public, anon, authenticated;
grant select, insert on table public.study_room_board_events to authenticated;

drop policy if exists "NEXTBYTE room members read whiteboard events" on public.study_room_board_events;
create policy "NEXTBYTE room members read whiteboard events"
  on public.study_room_board_events
  for select to authenticated
  using (
    (public.is_study_room_member(room_id) or public.is_study_room_owner(room_id))
    and exists (
      select 1
        from public.study_room_boards as board
       where board.id = study_room_board_events.board_id
         and board.room_id = study_room_board_events.room_id
    )
  );

drop policy if exists "NEXTBYTE members append own whiteboard events" on public.study_room_board_events;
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
    -- Undo/redo requests must target the caller's own stroke/clear event
    -- within this exact board; normal drawing and clear events need no target.
    and (
      event_type in ('stroke', 'clear')
      or (
        event_type in ('undo', 'redo')
        and nullif(event_data ->> 'target_event_id', '') is not null
        and exists (
          select 1
            from public.study_room_board_events as target
           where target.id::text = (study_room_board_events.event_data ->> 'target_event_id')
             and target.room_id = study_room_board_events.room_id
             and target.board_id = study_room_board_events.board_id
             and target.user_id = (select auth.uid())
             and target.event_type in ('stroke', 'clear')
        )
      )
    )
  );

-- Enable Realtime delivery if the standard Supabase publication exists.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = 'study_room_board_events'
     ) then
    execute 'alter publication supabase_realtime add table public.study_room_board_events';
  end if;
end;
$$;

commit;

-- Verification after migration (run manually in Supabase SQL Editor):
-- select column_name, data_type from information_schema.columns
--  where table_schema='public' and table_name='study_room_board_events'
--  order by ordinal_position;
-- select policyname, cmd from pg_policies
--  where schemaname='public' and tablename='study_room_board_events';
