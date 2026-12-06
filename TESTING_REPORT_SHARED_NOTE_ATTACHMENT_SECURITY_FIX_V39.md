# NEXTBYTE V39 — Shared Notes Attachment Ownership and Study Room Audit

Date: 6 December 2026

## Summary

The Shared Notes attachment modal was rejecting the creator before the database row was checked. The final attachment-manager handler relied on the cached note-card flags (`note.me` / `note.userId`) as an early authorization gate. Those UI values can be stale or missing after room refreshes and Android's native file-picker return. This matched the error shown in the supplied screenshots.

The attachment manager now verifies authorization from current Supabase data instead of trusting those cached flags.

## Frontend repairs

- `nbRequireSupabaseUser()` now obtains the authenticated user with `supabase.auth.getUser()` and fails closed if Supabase cannot verify the session. It no longer treats a locally cached session object as the authorization source.
- The new `verifiedSavedNote()` helper checks the room membership, fetches the saved row by both `id` and `room_id`, confirms that the row is a `shared-note`, and compares its database `user_id` with the verified Supabase user ID.
- The Add/Replace modal uses that verification when it opens and repeats it after the file picker returns, so Android/PWA rerenders cannot authorize an upload using stale card state.
- The attachment metadata update is compare-and-swap guarded by the previously read message body. It is filtered by note ID, room ID, and authenticated creator ID, then verified against the saved row before success is shown.
- Replacement uploads use a new unique path. The previous object is removed only after the new object and its note metadata are confirmed.
- Remove Attachment now re-verifies the saved row when the confirmation action runs, detaches and verifies the metadata first, and then attempts to delete the old object. The note itself remains saved.
- `noteItemFromRow()` no longer substitutes the viewer's user ID when a database message row lacks `user_id`. The note edit gate also compares the persisted author ID rather than depending on `note.me` alone.
- The service-worker cache was advanced to `nextbyte-pwa-v39-shared-note-verified-owner-attachment-repair`.

## Supabase changes applied to the connected NEXTBYTE project

Project: `NEXTBYTE` (`ueapykfpzpslmchixtdl`)

The following changes were applied through the connected Supabase project and then checked with read-only SQL queries:

- Kept `study-room-files` private (`public = false`) and retained the 20 MiB / 20 MB upload cap.
- Expanded the bucket MIME allowlist to include Markdown, CSV, and WEBP while retaining PDF, Office documents, TXT, PNG, and JPG/JPEG.
- Removed the old permissive Storage INSERT policy that allowed a room member to upload into another member's user-folder path. The remaining room upload policy requires the second folder segment to match `auth.uid()` and verifies room membership.
- Removed the older Storage DELETE policy that let room owners delete files stored under another member's folder. The remaining file-delete policy is creator-folder restricted.
- Removed the permissive shared-message UPDATE policy that allowed any room member to update any message row. The remaining message UPDATE policy requires the authenticated user to be the row author and a room member.
- Increased the `study_room_messages.body` check limit from 4,000 to 50,000 characters. The current note editor permits 20,000 characters, and the serialized `NB_SHARED_V1` payload needs additional room.
- RLS remained enabled on `study_rooms`, `study_room_members`, `study_room_messages`, and `storage.objects`.

The same idempotent SQL is included as `NEXTBYTE_SHARED_NOTE_ATTACHMENT_SECURITY_REPAIR.sql` for audit/reference. It does not delete application rows or Storage objects. It has already been applied to the connected NEXTBYTE project; do not run it again there unless you intentionally want to reapply the same policy definitions.

## Study Room inspection

Inspected the source wiring and live schema/policies for:

- Public and Private room records and membership.
- Chat and shared message loading.
- Shared Notes, including the saved-note attachment path.
- Tasks and per-member task-response records.
- Room Files upload and preview/download paths.
- Whiteboard records and access policies.
- Poll vote records and access policies.
- Room info rendering and room navigation.

The existing code contains handlers for Chat, Shared Notes, Tasks, Files, Whiteboard, Info, and poll voting. The public/private room restrictions remain in place. The legacy public/shared UI still contains older renderers retained for compatibility; the current render overrides continue to route the newer Shared Notes and Tasks interfaces.

## Verification results

### Passed

- HTML parser validation.
- Node.js syntax check for all 12 inline JavaScript blocks.
- Node.js syntax check for `sw.js`.
- JSON validation for `manifest.webmanifest`.
- Mocked ownership test using the actual extracted helper implementations:
  - verified Supabase user is used;
  - creator-owned saved note is accepted;
  - a different member is rejected;
  - a missing database `user_id` is rejected;
  - a non-`shared-note` message is rejected.
- Live Supabase verification confirmed:
  - private bucket and 20 MiB limit;
  - expanded MIME allowlist;
  - creator-only UPDATE policy on `study_room_messages`;
  - Storage INSERT policy enforces room ID + current user's folder ID;
  - old broad Storage upload and room-owner-delete policies are absent;
  - 50,000-character message-body constraint;
  - RLS remains enabled for the key room and Storage tables.
- Static source checks confirmed the attachment handler re-verifies the saved note after file selection, applies a compare-and-swap body filter, and uses the room/user/notes path structure.

### Not verified in this environment

- A real authenticated PDF upload/preview/download from the user's signed-in browser session.
- Cross-account access on two independent real user sessions.
- Android device-native file picker behavior on the user's exact phone/PWA installation.
- Vercel production deployment and the browser cache activation after deployment.
- Full interactive testing of every room control under real multi-user network conditions.

A headless Chromium launch did not complete in this environment, so no claim is made that a real browser session or Android device test passed. The source and mocked authorization checks passed, but the real upload flow still needs a quick on-device confirmation after the updated frontend is deployed.

## Remaining Supabase advisories

The post-change Supabase advisor scan still reports items outside the narrow attachment repair:

- Leaked Password Protection is disabled in Auth settings.
- Four public `SECURITY DEFINER` functions are callable by authenticated users: `is_study_room_member`, `is_study_room_owner`, `join_public_study_room`, and `join_study_room_by_code`. These were not changed because the join functions and membership helpers appear to participate in the existing room/RLS design; changing their execution model without a separate behavior/security audit could break room access.
- Other duplicated permissive policies remain on room, membership, poll, and workspace operations. The broad shared-message UPDATE and Storage upload/delete policies described above were specifically removed.
- Performance advisories remain for some RLS initialization plans and unindexed foreign keys.

These are recorded rather than hidden or marked as fixed.

## Deployment

1. Upload the complete contents of this project folder to the existing NEXTBYTE GitHub repository, keeping the project root layout intact.
2. Deploy the existing Vercel project from that repository. Do not change `supabase-config.js`; it contains the existing project URL and public publishable key only.
3. Open the deployed site once while online so the v39 service worker can install and replace the older cached app shell.
4. On Android, close and reopen NEXTBYTE after the new deployment is available.
5. In a room, create a new saved note, reopen its card, choose **Add attachment**, select a small PDF, and verify it appears on the note. Then refresh the room and verify Preview/Download.
6. For a full permission test, use a second signed-in account in the same Public Room and verify that it can read the attachment but cannot replace or remove the creator's attachment.

No additional SQL execution is needed for the connected NEXTBYTE Supabase project because the included repair SQL has already been applied and verified.
