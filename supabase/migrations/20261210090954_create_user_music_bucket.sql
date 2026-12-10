-- Private cloud music bucket used by NEXTBYTE Music.
-- Each account can manage only objects inside its own UUID folder.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'user-music',
  'user-music',
  false,
  52428800,
  ARRAY[
    'audio/mpeg',
    'audio/mp4',
    'audio/aac',
    'audio/x-aac',
    'audio/wav',
    'audio/x-wav',
    'audio/wave',
    'audio/ogg',
    'audio/opus',
    'audio/flac',
    'audio/webm',
    'audio/3gpp',
    'audio/aiff',
    'audio/x-aiff',
    'audio/x-m4a',
    'video/webm',
    'application/octet-stream'
  ]::text[]
)
ON CONFLICT (id) DO UPDATE
SET
  name = EXCLUDED.name,
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "NEXTBYTE read own music files" ON storage.objects;
CREATE POLICY "NEXTBYTE read own music files"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'user-music'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);

DROP POLICY IF EXISTS "NEXTBYTE upload own music files" ON storage.objects;
CREATE POLICY "NEXTBYTE upload own music files"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'user-music'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);

DROP POLICY IF EXISTS "NEXTBYTE update own music files" ON storage.objects;
CREATE POLICY "NEXTBYTE update own music files"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'user-music'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
)
WITH CHECK (
  bucket_id = 'user-music'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);

DROP POLICY IF EXISTS "NEXTBYTE delete own music files" ON storage.objects;
CREATE POLICY "NEXTBYTE delete own music files"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'user-music'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);
