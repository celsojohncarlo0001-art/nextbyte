# NEXTBYTE V40 — Tasks, Pulse, Shared Notes UI, and Room Profile Inspection

## Scope delivered

- Added an 8th primary navigation destination, **Pulse**, with a private file library and category folders: All Files, PDF Documents, Documents, Images, Videos, Audio, Spreadsheets, Presentations, Links, and Other Files.
- Pulse stores one Storage object per uploaded file in the existing private `user-study-files` bucket and stores category/name/path metadata in `public.pulse_files`. The All Files view is a filter over the same metadata rows; it does not copy files into multiple folders.
- Reworked the Public/Shared Study Room Tasks composer to start collapsed, expand from a Create task button, and retain a per-user/per-room draft when minimized. On a successful publish, the form collapses, the draft is cleared, and the new task is displayed first in the list.
- Task payload creation and editing now save and display the expected-result field. Each task card has a dedicated attachment section; creators can review selected PDF/image files locally, upload multiple allowed attachments, preview/download uploaded files, and remove attachments.
- Task attachment upload rechecks the authenticated user, room membership, current saved task row, and creator ID. Storage paths follow `room-id/user-id/tasks/task-id/...`; the database update uses a compare-and-swap condition on the saved message body, and cleanup checks whether a possibly committed path is already referenced before removing it.
- Preserved the V39 Shared Notes authoritative ownership repair. Added/retained mobile grid controls for Preview, Download, Replace file, and Remove file; the actions are visible in the generated note card markup.
- Added `public.user_profiles` populated from Auth user metadata, with triggers for future metadata changes. Room member roster loading now reads the directory and displays `display_name`, then username, then a non-identifying fallback. Raw user ID fragments are no longer displayed as names.
- Updated PWA cache key to `nextbyte-pwa-v40-pulse-task-attachment-member-profiles`.

## Database changes applied to connected NEXTBYTE Supabase project

Project: `NEXTBYTE` (`ueapykfpzpslmchixtdl`).

- Created `public.user_profiles` with RLS enabled and a SELECT policy limited to the current user and their Study Room peers. A trigger in the non-exposed `app_private` schema syncs display name, username, and avatar URL from `auth.users.raw_user_meta_data`. The trigger function is not executable by `anon` or `authenticated` clients.
- Backfilled existing Auth users into `user_profiles`. Read-only count check: 2 profile rows; both 2 rows have nonblank display names.
- Created `public.pulse_files` with RLS enabled and owner-only SELECT/INSERT/UPDATE/DELETE. Explicit table grants are limited to `authenticated`. File rows are constrained to the user's own `user-study-files` path; link rows are constrained to HTTP(S) links and have no Storage path.
- Kept `user-study-files` private and maintained the 20 MiB file-size limit. Extended allowed MIME types for Pulse's supported media, common archives, JSON, and XML formats. Existing user-folder Storage RLS policies remain in place.
- No new Storage bucket was created. No user accounts, workspace rows, task rows, note rows, or previously uploaded files were reset or deleted.

The additive migration is included as `NEXTBYTE_V40_PULSE_PROFILES_MIGRATION.sql`. It has already been applied to the connected Supabase project; do not re-run it on that same project unless intentionally resetting/migrating schema state.

## Verification performed

### Source/package checks

- HTML parsed with BeautifulSoup: document, html, head, and body elements present.
- All 13 inline JavaScript blocks passed `node --check`.
- `sw.js` passed `node --check`.
- `manifest.webmanifest` parsed as JSON.
- Duplicate HTML IDs: none found.
- Existing Supabase URL/key configuration file was retained without edits.

### Mocked functional checks against extracted application code

- Tasks initially renders with the creation form collapsed.
- Existing tasks and expected-result text render.
- The composer expands and its draft survives minimize/reopen.
- Publishing a task saves the expected-result field, adds the task to the list, clears the saved draft, and collapses the composer.
- Task attachment creator upload writes a path under the expected room/user/task hierarchy and saves metadata to the task message.
- A different room member attempting to attach to another user's task is rejected before a Storage upload is attempted.
- Shared Notes rendered markup contains visible Preview, Download, Replace file, and Remove file controls.
- Pulse UI renders category folders and its All Files list.
- Pulse upload mocks mapped PDF, image, video, audio, XLSX, PPTX, CSV, and ZIP inputs to the expected categories; generated paths begin with the authenticated user's ID and `/pulse/`; the file input was reset after upload.

### Live Supabase checks

- Confirmed `pulse_files` and `user_profiles` exist with RLS enabled.
- Confirmed Pulse metadata policy is owner-only for authenticated users.
- Confirmed room profile SELECT policy permits the current user and room members only.
- Confirmed profile sync triggers exist for Auth user INSERT and `raw_user_meta_data` UPDATE.
- Confirmed `user-study-files` remains private with a 20 MiB limit and the expected MIME types.
- Confirmed existing Storage owner-folder policies remain present.

## Outstanding end-to-end checks

These require the running deployed app and a real authenticated browser/device session; they have not been represented as passed:

- Real Android Chrome/PWA file-picker round trips and touch-layout inspection.
- Real Supabase Storage uploads/downloads/previews for task and Pulse files.
- Cross-account room-member visibility and authorization using two actual user accounts.
- Actual Auth profile-name change followed by a live room roster refresh.
- Vercel production build and deployment.

A headless Chromium navigation attempt did not complete in this execution environment, so visual browser/device QA remains outstanding despite successful static and mocked tests.

## Existing Supabase security advisories not changed

The live Supabase security advisor still reports pre-existing warnings for leaked-password protection being disabled and four exposed SECURITY DEFINER room membership/join RPC functions in the `public` schema. These were not changed as part of V40 because altering existing room authorization/join functions without a dedicated behavior review could break room access. Review the linked Supabase advisor warnings before production hardening.

## Deployment notes

- Upload this complete project to the existing NEXTBYTE Git repository and deploy the existing Vercel project.
- Keep the existing Supabase project URL and publishable/anon key configuration unchanged.
- The new V40 SQL migration is already applied to the connected project. Do not run it again there.
- After deployment, test with the original creator and another room member, then repeat on Android Chrome/PWA.
