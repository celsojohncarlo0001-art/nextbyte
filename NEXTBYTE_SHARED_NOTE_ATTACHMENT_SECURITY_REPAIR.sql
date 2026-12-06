-- NEXTBYTE Shared Notes attachment and room-message security repair.
-- Safe to run on the existing NEXTBYTE project. This migration changes policy
-- definitions and validation limits only; it does not delete application rows
-- or Storage objects, and it keeps study-room-files private.

begin;

-- The editor allows up to 20,000 characters. NB_SHARED_V1 JSON escaping can
-- expand that content, so reserve enough room for the serialized payload.
alter table public.study_room_messages
  drop constraint if exists study_room_messages_body_check;
alter table public.study_room_messages
  add constraint study_room_messages_body_check
  check (char_length(btrim(body)) between 1 and 50000);

-- Remove a legacy permissive policy that allowed any room member to update
-- any message row. Each message/task/note response remains editable only by
-- the authenticated author. RLS remains enabled.
drop policy if exists "room members can update shared tasks" on public.study_room_messages;
drop policy if exists "NEXTBYTE authors update own messages" on public.study_room_messages;
create policy "NEXTBYTE authors update own messages"
  on public.study_room_messages
  for update to authenticated
  using (
    user_id = (select auth.uid())
    and public.is_study_room_member(room_id)
  )
  with check (
    user_id = (select auth.uid())
    and public.is_study_room_member(room_id)
  );

-- Remove an older upload policy which checked room membership but did not
-- require folder segment 2 to equal auth.uid(). The existing
-- "NEXTBYTE room members upload own room files" policy enforces both.
drop policy if exists "study room members can upload files" on storage.objects;

-- A room owner must not be able to delete another member's stored attachment
-- directly while leaving the note's metadata pointing at a missing object.
-- Keep the existing creator-owned delete policy as the only room-file delete
-- permission.
drop policy if exists "members delete own room files or room owner deletes all" on storage.objects;

-- Keep the existing bucket private and 20 MiB maximum, while allowing every
-- file type advertised in the NEXTBYTE Shared Notes UI.
update storage.buckets
set public = false,
    file_size_limit = 20971520,
    allowed_mime_types = array[
      'application/pdf',
      'application/msword',
      'application/x-msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/plain',
      'text/markdown',
      'text/x-markdown',
      'text/csv',
      'image/png',
      'image/jpeg',
      'image/webp',
      'application/octet-stream'
    ]::text[]
where id = 'study-room-files';

-- Fail the migration if the expected existing bucket was not found.
do $$
begin
  if not exists (select 1 from storage.buckets where id = 'study-room-files') then
    raise exception 'Expected existing study-room-files bucket was not found; no new bucket was created.';
  end if;
end;
$$;

commit;
