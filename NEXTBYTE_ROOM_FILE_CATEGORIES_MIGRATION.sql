-- NEXTBYTE Study Room categorized-file upload support (v40).
-- Run this once in the Supabase SQL Editor before uploading video, audio,
-- GIF, archive, or additional data-file types through the Study Rooms Files tab.
-- This updates the EXISTING private bucket only. It creates no bucket, changes
-- no Storage RLS policies, and does not make stored files public.

begin;

do $$
begin
  if not exists (select 1 from storage.buckets where id = 'study-room-files') then
    raise exception 'Expected existing study-room-files bucket was not found; no bucket was created.';
  end if;
end;
$$;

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
      'application/vnd.oasis.opendocument.text',
      'application/vnd.oasis.opendocument.spreadsheet',
      'application/vnd.oasis.opendocument.presentation',
      'application/rtf',
      'application/epub+zip',
      'text/plain',
      'text/markdown',
      'text/x-markdown',
      'text/csv',
      'application/json',
      'application/xml',
      'text/xml',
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
      'audio/x-wav',
      'audio/mp4',
      'audio/ogg',
      'audio/aac',
      'audio/flac',
      'application/zip',
      'application/x-zip-compressed',
      'application/vnd.rar',
      'application/x-rar-compressed',
      'application/x-7z-compressed',
      'application/octet-stream'
    ]::text[]
where id = 'study-room-files';

commit;
