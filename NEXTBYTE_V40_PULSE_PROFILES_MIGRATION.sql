-- NEXTBYTE V40: private Pulse file metadata + room member profile directory.
-- Additive and data-preserving. Existing Storage bucket and authentication are retained.

begin;

create schema if not exists app_private;

create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  username text,
  avatar_url text,
  updated_at timestamptz not null default now(),
  constraint user_profiles_display_name_length check (display_name is null or char_length(display_name) <= 120),
  constraint user_profiles_username_length check (username is null or char_length(username) <= 80)
);

alter table public.user_profiles enable row level security;
revoke all on table public.user_profiles from anon, public;
grant select on table public.user_profiles to authenticated;

drop policy if exists "NEXTBYTE users read own or room-mate profiles" on public.user_profiles;
create policy "NEXTBYTE users read own or room-mate profiles"
  on public.user_profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1
      from public.study_room_members as viewer
      join public.study_room_members as target
        on target.room_id = viewer.room_id
      where viewer.user_id = (select auth.uid())
        and target.user_id = user_profiles.id
    )
  );

create or replace function app_private.sync_user_profile_from_auth()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  resolved_name text;
  resolved_username text;
  resolved_avatar text;
begin
  resolved_name := nullif(left(btrim(coalesce(meta->>'display_name', meta->>'full_name', meta->>'name', '')), 120), '');
  resolved_username := nullif(left(btrim(coalesce(meta->>'username', meta->>'preferred_username', '')), 80), '');
  resolved_avatar := nullif(btrim(coalesce(meta->>'avatar_url', meta->>'picture', '')), '');
  if resolved_avatar is not null and resolved_avatar !~* '^https?://' then
    resolved_avatar := null;
  end if;

  insert into public.user_profiles (id, display_name, username, avatar_url, updated_at)
  values (new.id, resolved_name, resolved_username, resolved_avatar, now())
  on conflict (id) do update
    set display_name = excluded.display_name,
        username = excluded.username,
        avatar_url = excluded.avatar_url,
        updated_at = now();
  return new;
end;
$$;

revoke all on function app_private.sync_user_profile_from_auth() from public, anon, authenticated;
drop trigger if exists nextbyte_sync_user_profile_insert on auth.users;
drop trigger if exists nextbyte_sync_user_profile_update on auth.users;
create trigger nextbyte_sync_user_profile_insert
  after insert on auth.users
  for each row execute function app_private.sync_user_profile_from_auth();
create trigger nextbyte_sync_user_profile_update
  after update of raw_user_meta_data on auth.users
  for each row execute function app_private.sync_user_profile_from_auth();

-- Backfill profile labels for accounts already registered.
insert into public.user_profiles (id, display_name, username, avatar_url, updated_at)
select
  u.id,
  nullif(left(btrim(coalesce(u.raw_user_meta_data->>'display_name', u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', '')), 120), ''),
  nullif(left(btrim(coalesce(u.raw_user_meta_data->>'username', u.raw_user_meta_data->>'preferred_username', '')), 80), ''),
  case
    when coalesce(u.raw_user_meta_data->>'avatar_url', u.raw_user_meta_data->>'picture', '') ~* '^https?://'
    then u.raw_user_meta_data->>'avatar_url'
    else null
  end,
  now()
from auth.users as u
on conflict (id) do update
  set display_name = excluded.display_name,
      username = excluded.username,
      avatar_url = excluded.avatar_url,
      updated_at = now();

create table if not exists public.pulse_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  bucket_id text references storage.buckets(id) on delete restrict,
  storage_path text,
  file_name text not null check (char_length(btrim(file_name)) between 1 and 255),
  mime_type text not null default 'application/octet-stream',
  size_bytes bigint not null default 0 check (size_bytes >= 0 and size_bytes <= 20971520),
  category text not null check (category in ('pdf','documents','images','videos','audio','spreadsheets','presentations','links','other')),
  kind text not null check (kind in ('file','link')),
  source_url text,
  created_at timestamptz not null default now(),
  constraint pulse_files_kind_storage_consistency check (
    (kind = 'file'
      and bucket_id = 'user-study-files'
      and storage_path is not null
      and storage_path like user_id::text || '/pulse/%'
      and source_url is null
      and category <> 'links')
    or
    (kind = 'link'
      and bucket_id is null
      and storage_path is null
      and source_url is not null
      and category = 'links'
      and source_url ~* '^https?://')
  )
);

alter table public.pulse_files enable row level security;
revoke all on table public.pulse_files from anon, public;
grant select, insert, update, delete on table public.pulse_files to authenticated;

drop policy if exists "NEXTBYTE users manage own Pulse files" on public.pulse_files;
create policy "NEXTBYTE users manage own Pulse files"
  on public.pulse_files
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create index if not exists pulse_files_user_created_idx
  on public.pulse_files (user_id, created_at desc);
create index if not exists pulse_files_user_category_created_idx
  on public.pulse_files (user_id, category, created_at desc);
create unique index if not exists pulse_files_unique_storage_object_idx
  on public.pulse_files (bucket_id, storage_path)
  where storage_path is not null;

-- Use the existing private bucket and existing uid-first RLS folder layout.
update storage.buckets
set public = false,
    file_size_limit = 20971520,
    allowed_mime_types = array[
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/plain',
      'text/markdown',
      'text/csv',
      'image/png',
      'image/jpeg',
      'image/webp',
      'image/gif',
      'video/mp4',
      'video/webm',
      'video/quicktime',
      'video/x-m4v',
      'audio/mpeg',
      'audio/wav',
      'audio/mp4',
      'audio/ogg',
      'application/zip',
      'application/x-7z-compressed',
      'application/vnd.rar',
      'application/json',
      'application/xml',
      'application/octet-stream'
    ]::text[]
where id = 'user-study-files';

-- Fail the migration rather than silently creating references to a missing bucket.
do $$
begin
  if not exists (select 1 from storage.buckets where id = 'user-study-files' and public = false) then
    raise exception 'The existing private user-study-files bucket was not found or is not private.';
  end if;
end;
$$;

commit;
