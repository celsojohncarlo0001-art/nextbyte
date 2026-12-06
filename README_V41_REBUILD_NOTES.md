# NEXTBYTE V41 corrected rebuild notes

## Source baseline and limitation

This rebuild was produced from the newest NEXTBYTE ZIP available in the current workspace: `nextbyte-main-youtube-music-playlist-queue-v37.zip` (8.7 MB). No V40/V41 project ZIP or original V41 migration SQL was available. The package keeps the available project source, assets, and existing repairs, then adds the specific V41 changes described here. It is therefore a **best-effort rebuild**, not a byte-for-byte continuation of an unavailable V40/V41 project.

## Corrections based on the live schema details supplied

The following column names were confirmed by the project owner:

- `public.user_profiles.id` is the UUID profile key. There is no `user_profiles.user_id` column in the supplied schema.
- `public.study_room_members.user_id` is the correct membership user column.
- `public.study_room_boards` uses `created_by` and `updated_by`; it does not use a generic `user_id` column.
- `public.study_rooms` uses `id` and `owner_id`.
- `public.study_room_board_events` did not exist when it was checked.

The migration uses these names and deliberately does not redefine `public.is_study_room_member(uuid)` or `public.is_study_room_owner(uuid)`, and does not replace existing policies on `study_room_boards`.

## Supabase migration steps

1. Export/back up the current database and Storage objects before applying database changes.
2. Confirm that the existing NEXTBYTE Study Rooms setup and `study_room_boards` table are already in place. This migration does not create or repair the base rooms/boards schema.
3. Open Supabase SQL Editor and run **only** `NEXTBYTE_V41_PROFILE_AND_WHITEBOARD_EVENTS_MIGRATION.sql` for this V41 rebuild. Do not rerun older base-room migrations just to apply this patch.
4. Confirm the `study_room_board_events` table exists and has `id`, `room_id`, `board_id`, `user_id`, `event_type`, `event_data`, and `created_at`.
5. Confirm the table has RLS enabled and the two V41 policies exist. Realtime is added to `supabase_realtime` when that publication exists.
6. Deploy the project over HTTPS or open it in the environment used for the app, refresh/reinstall its PWA shell, and sign in with two test accounts in the same room.

If the SQL raises an error, do not repeatedly rerun it. Save the complete Supabase error and the statement it points to, then compare the actual database constraints and policies before making another change.

## What changed in the app

### Member names in Room Info

The roster fetches `user_profiles.id, display_name, username, avatar_url`, keyed by each `study_room_members.user_id`. The profile policy allows a user to read their own profile and the profiles of users sharing a room. Private personal rooms continue to use their original Info view.

### Room Files folders

The Files tab groups existing shared attachments by extension: All Files, PDF Documents, Images, Word Documents, Presentations, Spreadsheets, Text Files, and Other Files. No Storage object is moved or renamed. Existing private-bucket upload, signed Preview/Download, and creator-only Delete behavior are retained.

### Append-only collaborative whiteboard events

The existing `study_room_boards.image_data` value is loaded as a legacy starting canvas. New pen/eraser/shape strokes, clear actions, undo actions, and redo actions are written as separate rows to `study_room_board_events`. The event table has no client UPDATE/DELETE grants. The app subscribes to INSERT events for cross-client updates.

The canvas keeps a stable internal drawing coordinate space and is resized visually with CSS only. This prevents the existing snapshot-only resize helper from silently changing vector coordinates.

### Existing features retained from the available archive

The available archive already contained Shared Notes Preview/Download/Replace Attachment behavior and Study Hub category folders. Those features were retained rather than rebuilt in this patch.

## Important compatibility note

New event-backed whiteboard drawing is intended for clients running this V41 rebuild with the V41 migration applied. An older NEXTBYTE build that still writes complete `image_data` snapshots can overwrite the board snapshot independently of the event log. Do not mix older snapshot-writing clients with this event-backed whiteboard for collaborative editing.

## Security notes

- The SQL file contains no Supabase service-role key or project secret.
- Room membership helpers and existing `study_room_boards` policies are left intact.
- Profile SELECT access is restricted by room membership, including a restrictive RLS boundary to prevent an older permissive policy from broadening reads.
- Whiteboard event SELECT/INSERT policies verify the same room and board. Undo/redo events must target the caller's own stroke/clear event.
- The Auth trigger is schema-qualified and has an empty `search_path`; it copies display metadata only and does not use metadata for authorization.

## Verification still required on the owner's environment

This package was not connected to the user's Supabase project and could not execute SQL against their database. The browser/device test environment was also unavailable. Complete the manual checks in `TESTING_REPORT_NEXTBYTE_V41_REBUILD.md` before publishing to users.
