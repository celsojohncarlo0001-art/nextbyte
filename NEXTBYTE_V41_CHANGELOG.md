# NEXTBYTE V41 — Study Rooms Improvements

Base: NEXTBYTE V40

## Changes

### Shared Notes
- Added distinct blue Preview and teal Replace File actions.
- Kept the actions responsive and touch-friendly on narrow layouts.
- Preserved the existing note ownership checks for replacement and deletion.

### Room Files
- Added a folder-first view: the main Files screen shows folders and counts only.
- File and link records appear inside the selected category, with a Back to folders control.
- All Files includes the available file and link records without copying Storage objects.
- Upload File and Add Link are grouped together at the top of the Files screen.
- Kept the existing Supabase upload/storage flow and file access checks.

### Room Info
- Added a room-scoped `user_profiles` lookup for member display names and avatars.
- Names use `display_name`, then `username`; a neutral “Member” label is used when no name is available.
- Email addresses are not used as the public member label.
- Kept the existing public-room Lock-In activity and private-room study tools / owner actions.

### Whiteboard
- Added an append-only `study_room_board_events` log for strokes, clear actions, and undo/redo snapshots.
- Uses normalized drawing coordinates so saved strokes can be replayed at the current canvas dimensions.
- Queues writes sequentially and retains failed pending operations on screen for retry.
- Replays the previous saved board image as a baseline, then applies V41 events in order.
- Keeps room membership checks in the database policies and subscribes to room-scoped Realtime inserts.

### App cache and release
- Updated the service-worker cache key to the V41 release name.
- Updated the About panel's product version label to 4.1.

## Required Supabase setup

Run `NEXTBYTE_V41_PROFILES_AND_WHITEBOARD_EVENTS_MIGRATION.sql` in the Supabase SQL Editor **after the existing NEXTBYTE room setup / `NEXTBYTE_ENHANCEMENTS.sql` has been applied**.

The migration creates:
- `public.user_profiles` — exposes only display name, username, and avatar URL to the account owner and users sharing a room.
- `public.study_room_board_events` — stores ordered whiteboard operations, with RLS requiring valid room membership/ownership.

It does not modify Storage bucket visibility or Storage RLS policies, and it does not add a new room-file Storage object for folder categories.

## Deployment

1. Keep a backup of the current deployed V40 project.
2. In Supabase SQL Editor, run the V41 migration once after the existing room schema is present.
3. Deploy the contents of this ZIP using the same hosting and Supabase configuration as V40. Do not replace the existing Supabase URL or anon key with new credentials.
4. Reload the site after deployment. The V41 service-worker cache key is different, so clients can fetch the updated app shell.
5. Test one public room and one private room with real accounts: Shared Notes attachment actions, folder upload/link behavior, Info names, and Whiteboard persistence across a refresh and a second authorized account.

## Notes

Whiteboard persistence and cross-member Realtime drawing history require the V41 migration. Before it is run, the existing saved board image is still retained, but new V41 event operations cannot be persisted to the new event table. See the V41 testing report for verification boundaries.
