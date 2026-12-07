# NEXTBYTE — Final corrected package (December 6, 2026)

## Package cleanup and corrections

- Used the user-supplied NEXTBYTE archive as the source of truth and retained the existing app modules and V41 UI integrations.
- Removed embedded backup ZIPs, duplicate/typo-named SQL copies, obsolete test-report files, and an unused standalone copy of the V41 patch that was already inlined in `index.html`.
- Removed the obsolete V41 SQL variant that expected `user_profiles.user_id`; the retained migration uses the supplied schema's `user_profiles.id`.
- Changed the room-member fallback to the neutral label `Member` rather than displaying part of the account UUID.
- Removed the email-local-part fallback from profile synchronization so email addresses are not converted into public room-member labels. Existing saved names/usernames are preserved.
- Bumped the service-worker app-shell cache key to V42 so installed clients request the corrected package.
- Replaced stale deployment instructions with a single current setup guide.

## V41 features retained

- Profile-backed room roster lookup using `user_profiles.id`.
- Study Room file category folders without moving or renaming original Storage objects.
- Append-only collaborative whiteboard events for strokes, clear, undo, and redo.
- Existing Shared Notes, Study Hub, tasks, YouTube Music queue, PDF preview, cloud workspace, and authentication features.

## Verification boundary

Node.js syntax checks passed for all inline scripts, the service worker, and the API route. The web-app manifest parsed successfully, and the final ZIP passed its integrity test. No live Supabase SQL execution, production deployment, or physical Android device test was performed.

---



## V43 — Study Rooms offline foundation and Files/Links repair (6 December 2026)
- Added account-scoped IndexedDB room snapshots, saved offline file blobs, queued chat/link/file operations, and whiteboard event outbox support.
- Added online/offline/pending synchronization status and server-side account/room revalidation before queue flush.
- Added a Links category and Open/Copy/Edit actions to the active room Files view.
- Added local-to-server whiteboard event ID reconciliation for queued undo/redo.
- Bumped the app-shell cache to V43 and added the offline room module to the precache list.
- Added NEXTBYTE_ROOM_OFFLINE_SYNC_MIGRATION.sql and a static release validation script.
- Shared Notes and Shared Tasks remain online-only in this release; see NEXTBYTE_STUDY_ROOMS_V43_REPAIR_REPORT.md for test limits and deployment requirements.

## V44 — Offline music retry and database safety preparation
- Recover pending account-scoped music blobs after reload and retry uploads independently, preserving failed items for later retry.
- Use deterministic user-scoped music object paths with upsert during pending synchronization, and remove cached blobs when a track is deleted.
- Prevent cached offline copies of already-cloud-backed music from being mistaken for pending uploads.
- Improve login and account-creation forms with Enter-key submission, email/password autocomplete, retained email values after validation, duplicate-submit protection, and clear progress/error states; preserve the email after email-confirmation signup.
- Add `NEXTBYTE_V44_SECURITY_SYNC_REPAIR.sql` for staged review of whiteboard RLS recursion, room-creation policy overlap, and mutation-ID idempotency. The migration is prepared only and has not been applied.
- Preserve the existing visibility of any `user-avatars` bucket by creating it only if absent.
- Add the V44 repair report, migration guide, and testing report. Live Supabase and browser/device verification remain blocked.
- Repair the Supabase Auth client configuration and single core auth bootstrap listener; handle OAuth cancellation callbacks and password-recovery sessions, and use session-scoped Auth token storage.
- Send email-confirmation links to the validated current app URL and coalesce concurrent workspace loads; invalidate stale auth loads on account changes, recovery, and sign-out.
- Prevent account-switch workspace writes from running stale debounce timers; only coalesce workspace requests from the current auth epoch, and clear the previous account's visible workspace while switching.
- Sanitize authentication errors and add accessible show/hide password controls to login, registration, and password recovery forms.
- Add `NEXTBYTE_AUTH_SETUP.md` documenting Email/Google provider setup, callback URI, redirect allowlists, and staging verification. No Supabase Auth settings were changed.
- Generate Supabase browser config from Vercel-scoped environment variables, fail closed on missing/mismatched projects, show a staging banner, and avoid caching deployment-specific config.
- Build the complete static application into Vercel's configured `public/` output directory and include the generated Supabase config without moving the root API function.
