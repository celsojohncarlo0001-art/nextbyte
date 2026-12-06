-- NEXTBYTE V41: profile names for room Info + append-only whiteboard operations.
-- Run once in Supabase SQL Editor AFTER NEXTBYTE_ENHANCEMENTS.sql.
-- This migration does not modify existing room data, boards, Storage objects, or Storage policies.

begin;

do $$
begin
  if to_regclass('public.study_rooms') is null
     or to_regclass('public.study_room_members') is null
     or to_regclass('public.study_room_boards') is null then
    raise exception 'NEXTBYTE room tables are missing. Run NEXTBYTE_ENHANCEMENTS.sql first.';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1) Room-visible profile fields.
-- Auth users cannot read one another's auth.users records from the browser.
-- This table exposes only display name, username and avatar to users sharing
-- at least one room. It never exposes email addresses or authentication data.
-- ---------------------------------------------------------------------------
create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  username text,
  avatar_url text,
  updated_at timestamptz not null default now()
);

revoke all on table public.user_profiles from public, anon, authenticated;
grant select on table public.user_profiles to authenticated;
alter table public.user_profiles enable row level security;

create or replace function public.nb_can_read_roommate_profile(p_target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and (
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

drop policy if exists "NEXTBYTE room members read permitted profile fields" on public.user_profiles;
create policy "NEXTBYTE room members read permitted profile fields"
  on public.user_profiles
  for select to authenticated
  using (public.nb_can_read_roommate_profile(user_id));

create or replace function public.nb_sync_user_profile_from_auth()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_profiles (user_id, display_name, username, avatar_url, updated_at)
  values (
    new.id,
    nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', '')), ''),
    nullif(btrim(coalesce(new.raw_user_meta_data ->> 'username', new.raw_user_meta_data ->> 'preferred_username', '')), ''),
    nullif(btrim(coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture', '')), ''),
    now()
  )
  on conflict (user_id) do update set
    display_name = coalesce(excluded.display_name, public.user_profiles.display_name),
    username = coalesce(excluded.username, public.user_profiles.username),
    avatar_url = coalesce(excluded.avatar_url, public.user_profiles.avatar_url),
    updated_at = now();
  return new;
end;
$$;

revoke all on function public.nb_sync_user_profile_from_auth() from public, anon, authenticated;
drop trigger if exists nb_sync_user_profile_from_auth on auth.users;
create trigger nb_sync_user_profile_from_auth
  after insert or update of raw_user_meta_data on auth.users
  for each row execute function public.nb_sync_user_profile_from_auth();

-- Backfill profile fields for existing users. No email is copied into display_name.
insert into public.user_profiles (user_id, display_name, username, avatar_url, updated_at)
select
  u.id,
  nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', '')), ''),
  nullif(btrim(coalesce(u.raw_user_meta_data ->> 'username', u.raw_user_meta_data ->> 'preferred_username', '')), ''),
  nullif(btrim(coalesce(u.raw_user_meta_data ->> 'avatar_url', u.raw_user_meta_data ->> 'picture', '')), ''),
  now()
from auth.users as u
on conflict (user_id) do update set
  display_name = coalesce(excluded.display_name, public.user_profiles.display_name),
  username = coalesce(excluded.username, public.user_profiles.username),
  avatar_url = coalesce(excluded.avatar_url, public.user_profiles.avatar_url),
  updated_at = now();

-- ---------------------------------------------------------------------------
-- 2) Append-only whiteboard operation history.
-- Keep the existing study_room_boards.image_data field as the original board
-- baseline. V41 strokes/erasures/clears/undo snapshots are appended separately.
-- ---------------------------------------------------------------------------
create table if not exists public.study_room_board_events (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.study_rooms(id) on delete cascade,
  board_id uuid not null references public.study_room_boards(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  client_id text not null,
  operation jsonb not null,
  created_at timestamptz not null default now(),
  constraint study_room_board_events_client_id_key unique (client_id)
);

create index if not exists study_room_board_events_replay_idx
  on public.study_room_board_events (room_id, board_id, created_at, id);

alter table public.study_room_board_events replica identity full;
alter table public.study_room_board_events enable row level security;
revoke all on table public.study_room_board_events from public, anon, authenticated;
grant select, insert on table public.study_room_board_events to authenticated;

drop policy if exists "NEXTBYTE members read board event history" on public.study_room_board_events;
create policy "NEXTBYTE members read board event history"
  on public.study_room_board_events
  for select to authenticated
  using (public.is_study_room_member(room_id) or public.is_study_room_owner(room_id));

drop policy if exists "NEXTBYTE members append own board events" on public.study_room_board_events;
create policy "NEXTBYTE members append own board events"
  on public.study_room_board_events
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (public.is_study_room_member(room_id) or public.is_study_room_owner(room_id))
    and exists (
      select 1 from public.study_room_boards as board
      where board.id = study_room_board_events.board_id
        and board.room_id = study_room_board_events.room_id
    )
  );

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'study_room_board_events'
     ) then
    alter publication supabase_realtime add table public.study_room_board_events;
  end if;
end $$;

commit;
