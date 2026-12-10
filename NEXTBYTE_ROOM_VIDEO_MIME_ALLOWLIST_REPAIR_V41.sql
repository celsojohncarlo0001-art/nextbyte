-- NEXTBYTE Study Room video MIME allowlist repair (versioned follow-up).
-- Apply only after reviewing the existing bucket configuration. This migration
-- unions supported video MIME types into the existing allowlist; it does not
-- replace the allowlist, alter bucket privacy/size settings, or touch policies.

begin;

do $$
begin
  if not exists (
    select 1
    from storage.buckets
    where id = 'study-room-files'
  ) then
    raise exception 'Expected existing study-room-files bucket was not found; no bucket was created.';
  end if;
end;
$$;

update storage.buckets
set allowed_mime_types = (
  select array_agg(mime_type order by mime_type)
  from (
    select distinct mime_type
    from unnest(
      coalesce(allowed_mime_types, array[]::text[])
      || array[
        'video/mp4',
        'video/webm',
        'video/quicktime',
        'video/x-m4v'
      ]::text[]
    ) as mime_type
  ) as allowed
)
where id = 'study-room-files';

commit;
