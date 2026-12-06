# NEXTBYTE V41 rebuild — testing report

## Automated/static checks completed

- The V41 JavaScript patch passed `node --check`.
- The final `index.html` inline scripts were checked individually with Node.js syntax validation.
- `sw.js` passed Node.js syntax validation after the cache-version change.
- `manifest.webmanifest` was parsed as JSON.
- The HTML document was parsed and checked for the closing body/html tags and the V41 patch marker.
- The V41 patch is wired into both existing board-load paths that previously called the snapshot renderer.
- The responsive whiteboard snapshot-resize routine now skips the event-backed canvas to preserve vector coordinates.
- The SQL migration was statically inspected against the schema supplied by the project owner. It uses `user_profiles.id`, `study_room_members.user_id`, and `study_room_boards.created_by` / `updated_by`.
- The ZIP archive was checked with `unzip -t` after packaging.

## Not performed

- The SQL migration was **not** executed against the owner's live Supabase project. It assumes `user_profiles.id` has a single-column primary-key or unique constraint; the migration checks this before using `ON CONFLICT (id)`.
- The Auth trigger, RLS policy behavior, Storage access, and Realtime event delivery were not live-tested with real Supabase sessions.
- No authenticated two-user browser or Android APK end-to-end run was performed.
- No claim is made that all code paths work in the target deployment until those checks are completed.

## Manual verification checklist

1. Run `NEXTBYTE_V41_PROFILE_AND_WHITEBOARD_EVENTS_MIGRATION.sql` in Supabase SQL Editor. Confirm it completes without error.
2. Inspect `public.study_room_board_events` and confirm RLS is enabled and the two `NEXTBYTE` policies exist.
3. Create or sign in with two test users, add both to the same public Study Room, and verify the Info tab displays their profile display names rather than UUID placeholders.
4. Verify a user outside the room cannot select either member's profile row through the public API.
5. In Room Files, upload one PDF and one image. Confirm category counts, folder filtering, Preview, Download, and creator-only Delete.
6. In the whiteboard, draw a pen line, a shape, and an eraser stroke. Switch to another tab and return; confirm the drawing is restored.
7. Open the same room on a second signed-in device/browser and confirm new strokes, clear, undo, and redo arrive through Realtime.
8. Delete a whiteboard and confirm its event rows cascade with the board.
9. Verify that an older snapshot-writing client is not concurrently editing the same board.
10. Test at the target Android viewport and in the packaged APK/WebView, including orientation changes and app relaunch.

## Known compatibility / source limitation

The project ZIP available in the current workspace was the V37-labelled NEXTBYTE archive. The V40/V41 project ZIP and original V41 SQL migration were not available. This package is a best-effort rebuild on that available baseline, not a guarantee that it contains every change from a missing V40/V41 archive. See `README_V41_REBUILD_NOTES.md`.
