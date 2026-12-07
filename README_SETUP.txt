NEXTBYTE — FINAL PACKAGE SETUP

1. DEPLOY THE WEBSITE
- Back up the current GitHub repository before replacing files.
- Extract this ZIP and upload the CONTENTS of the `nextbyte-main` folder to the repository root. Do not upload the ZIP as a single file.
- Preserve the folder structure, especially `api/link-preview.js`. Vercel uses that file for the `/api/link-preview` endpoint.
- Configure Vercel Production and Preview with separate `NEXTBYTE_SUPABASE_URL` and `NEXTBYTE_SUPABASE_ANON_KEY` values. Preview also requires `NEXTBYTE_SUPABASE_EXPECTED_PROJECT_REF`; `vercel.json` runs the fail-closed config generator. Never add a service-role or secret key to browser config.
- Commit and deploy from the branch connected to Vercel. Open the deployed site online after Vercel reports Ready.

2. UPDATE THE INSTALLED PWA
- The service-worker cache key is now V43. Open the updated website while online so the new app shell can install.
- Close and reopen the installed NEXTBYTE app if it continues showing an older cached screen.
- Do not clear browser storage unless you have separately exported/backed up any locally saved workspace data and offline files.

3. SUPABASE DATABASE — IMPORTANT
- Back up the database first. Never rerun every SQL file automatically. Some migrations replace RLS policies and are intended to be run only once or only when repairing a missing setup.
- For an existing NEXTBYTE installation that already has its Study Room tables, helpers, Storage buckets, and policies, do not rerun the base room SQL just to install V41. Check what is already installed and apply only the missing migration.
- The V41 migration in this package is exactly `NEXTBYTE_V41_PROFILE_AND_WHITEBOARD_EVENTS_MIGRATION.sql`. It uses `public.user_profiles.id` as the profile key, `public.study_room_members.user_id` as the membership key, and the existing room/board helpers. It creates the event table if it is missing and does not replace the existing board policies or membership helper functions.
- The migration checks that `user_profiles.id` is UUID and has a single-column primary-key/unique constraint. If that check fails, stop and inspect the actual table constraints before changing the schema. Do not rename `user_profiles.id` to `user_id`.
- Do not use an older migration named `NEXTBYTE_V41_PROFILES_AND_WHITEBOARD_EVENTS_MIGRATION.sql`; it was based on the wrong `user_profiles.user_id` column and is not included in this corrected package.

4. FRESH DATABASE SETUP (ONLY IF THESE OBJECTS DO NOT ALREADY EXIST)
- `schema.sql` — personal workspace table, if `public.user_workspaces` is missing.
- `NEXTBYTE_ROOM_SCHEMA.sql` — base Study Room tables, if they are missing; inspect existing same-named tables first.
- `NEXTBYTE_ENHANCEMENTS.sql` — room helpers, policies, whiteboard base table, and room-file Storage setup, after the room schema.
- `NEXTBYTE_STUDY_ROOM_VISIBILITY.sql` — public/private room visibility and access behavior.
- `NEXTBYTE_PUBLIC_ROOM_CHAT_REPAIR.sql` — author-only chat deletion, Realtime deletion support, and durable poll votes.
- `NEXTBYTE_SHARED_NOTE_ATTACHMENT_SECURITY_REPAIR.sql` — shared-note attachment and message policy repair.
- `NEXTBYTE_UPLOAD_STORAGE_FIX.sql` — review and run only when the personal upload buckets/policies need this repair.
- `NEXTBYTE_ROOM_FILE_CATEGORIES_MIGRATION.sql` — optional room bucket MIME-type expansion; run only if you need the additional file types described inside that SQL file.
- `NEXTBYTE_V41_PROFILE_AND_WHITEBOARD_EVENTS_MIGRATION.sql` — V41 room profile synchronization and append-only collaborative whiteboard event storage; run after the existing room setup.

If your database already contains these objects, compare its current schema and migration state rather than blindly replaying the list above. Keep all Storage buckets private and preserve existing user data.

5. POST-DEPLOYMENT CHECKS
- Sign in and confirm dashboard, Study Hub, Music, Tasks, Profile, and Study Rooms load.
- In a public Study Room, confirm member labels show display names/usernames or `Member`, not email addresses.
- Upload and preview a permitted room file and confirm it remains available to authorized members only.
- With two authorized accounts in one room, draw on the whiteboard, switch tabs, refresh, and verify event replay and Realtime updates.
- Test with the target Android browser/WebView and verify the PWA reloads after the V43 cache update.

TESTING LIMITS
Static JavaScript, manifest, and ZIP checks are included in `TESTING_REPORT_NEXTBYTE_V41_REBUILD.md`. A live Supabase migration, Vercel deployment, and physical Android end-to-end test were not performed while preparing this ZIP.


6. STUDY ROOMS OFFLINE SUPPORT (V43)
- room-offline.js adds account-partitioned IndexedDB storage for previously loaded room snapshots, whiteboard snapshots/events, downloaded room files, and supported queued actions.
- sw.js precaches this module as part of the V43 app shell. Supabase Auth, database, Storage, Realtime, and Functions requests remain excluded from service-worker caching.
- Open a room while signed in and online to cache its room snapshot. Use the Save offline control on a room file to store the actual file bytes on this device. The PDF viewer engine cache alone does not save a user's PDF document.
- Supported queued actions include shared chat/link messages, room file uploads, and V41 whiteboard events. They are re-authorized against the current Supabase account and room membership before synchronization. The app shows an Online/Offline and pending-work indicator.
- Shared Notes and Task edits that call their existing database handlers still require a connection; do not assume every room action is currently queueable offline. Reconnect before editing those records.
- Install NEXTBYTE_ROOM_OFFLINE_SYNC_MIGRATION.sql only after the corrected V41 migration and existing room schema are in place. It adds nullable client_mutation_id columns and per-user unique indexes to existing message and whiteboard-event tables. It does not delete or rewrite current rows and does not change RLS or Storage privacy.
- For an existing database, back it up and verify migration preconditions before running it. Never run the obsolete plural PROFILES migration; use the corrected singular PROFILE migration only if it has not already been applied.
- Offline room data is only a local read-only snapshot. A cached room does not grant permission to join, access a private room, or modify cloud data. Cloud writes are checked again with Supabase when the device reconnects.
- Browser storage can be cleared by the browser or operating system, and storage quotas can limit offline files. Keep important originals elsewhere.
