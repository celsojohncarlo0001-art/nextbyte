# NEXTBYTE Study Rooms V43 — Repair and Verification Report

Date: 6 December 2026
Source branch inspected: main
Working copy: additive V43 room-offline release package

## Summary

This package adds a targeted Study Rooms offline layer and repairs the active room Files renderer. It preserves the existing single-page app, Supabase project configuration, Public/Private Room model, existing private Storage bucket, V41 append-only whiteboard event architecture, and existing database records.

## Changes included

- Added room-offline.js with a dedicated IndexedDB database (nextbyte-room-offline) and separate stores for room snapshots, whiteboard caches, saved file blobs, and pending operations.
- Cached previously loaded, joined room snapshots under the signed-in account ID. Offline room snapshots are marked as cached/read-only; cached membership is never used as permission to synchronize a write.
- Added a room connection/synchronization indicator showing Online/Offline state, pending actions, failures, and a manual Sync now control.
- Added a Save offline action for uploaded room files. The actual file bytes are downloaded from the existing private study-room-files bucket using an authenticated signed URL and saved in IndexedDB.
- Added offline queueing for shared room text/chat messages, external links, file uploads, and V41 whiteboard events. Queue entries have client mutation IDs and preserve the original file blob where relevant.
- Revalidates the authenticated Supabase user and room owner/member access before synchronizing each queued write. Private rooms remain owner-only.
- Added a Links category in the active room Files renderer. External link records are distinguished from uploaded Storage files and have Open link / Copy link / Edit link actions for authorized authors.
- Added local-to-server whiteboard event ID reconciliation so offline undo/redo references are mapped to the corresponding persisted event ID during ordered synchronization.
- Bumped the service-worker cache to V43 and precaches room-offline.js. Supabase Auth, database, Storage, Realtime, and /api/ requests remain excluded from service-worker caching.
- Added NEXTBYTE_ROOM_OFFLINE_SYNC_MIGRATION.sql. It adds nullable idempotency columns and unique per-user indexes to room messages and whiteboard events. It does not drop data or modify RLS/Storage policies.
- Added scripts/validate-room-release.mjs for repeatable static release checks.

## Offline feature coverage

| Feature | Current package behavior |
|---|---|
| Previously loaded joined room snapshot | Cached and viewable offline |
| Previously saved room file | Actual file blob saved and openable offline |
| Uploaded file while offline | Queued locally and uploaded after reconnect |
| Shared text/chat message while offline | Queued locally and synchronized after reconnect |
| Shared website / external file link | Can be queued and listed in Files > Links |
| Whiteboard content | Cached board snapshot and event history |
| Whiteboard stroke / clear / undo / redo while offline | Queued as append-only events; server IDs are reconciled during ordered sync |
| Shared Notes create/edit | Still requires a connection |
| Shared Tasks create/update/response | Still requires a connection |
| Joining a room / changing membership offline | Not supported; online authorization is required |

Offline access depends on the user having opened the room while authenticated and online. Users must explicitly Save offline for file documents; caching the PDF viewer library does not cache PDF bytes. Browser storage can be cleared or quota-limited.

## Database migration and deployment

1. Back up the Supabase database.
2. Verify the corrected V41 migration has been installed: NEXTBYTE_V41_PROFILE_AND_WHITEBOARD_EVENTS_MIGRATION.sql (singular PROFILE). Do not run the obsolete plural PROFILES migration.
3. Apply NEXTBYTE_ROOM_OFFLINE_SYNC_MIGRATION.sql in Supabase SQL Editor. It requires study_room_messages and study_room_board_events to exist. It is additive and safe for existing rows because legacy rows retain a NULL mutation ID.
4. Deploy the complete ZIP contents to the existing Vercel project root, keeping api/link-preview.js and all existing paths intact. Keep supabase-config.js unchanged.
5. Open NEXTBYTE online and allow the V43 service worker to install. Close and reopen the installed PWA.
6. Test with two authorized accounts in a Public Room, and separately test the room owner in a Private Room.

## Verification performed in this package environment

- scripts/validate-room-release.mjs: PASS.
- 13 inline JavaScript blocks compiled with Node's JavaScript parser: PASS.
- room-offline.js syntax: PASS.
- sw.js syntax: PASS.
- manifest.webmanifest JSON parsing: PASS.
- Static checks for the Links category, offline file action, whiteboard outbox wiring, account-scoped IndexedDB, authorization rechecks, service-worker exclusion of Supabase/API requests, and the additive migration: PASS.

## Not performed / blocked

- The new SQL migration was not executed against the live Supabase project.
- No live Supabase Auth/RLS/Storage authorization test was performed.
- No real multi-account Realtime test was performed.
- No production Vercel deployment was made.
- No physical Android Chrome or installed PWA test was performed.
- No real offline browser session was run against two accounts.
- Shared Notes and Shared Tasks are not yet included in the offline outbox; their mutation controls show a connection-required message while offline.

These are not marked as passed. They require the live Supabase project, deployment, and actual authenticated devices/accounts.

## Test statuses

| Test | Status | Evidence |
|---|---|---|
| Inline JavaScript syntax | PASS | 13 inline blocks compiled |
| Offline module syntax | PASS | node --check room-offline.js |
| Service-worker syntax | PASS | node --check sw.js |
| Manifest parsing | PASS | python3 -m json.tool manifest.webmanifest |
| Static room/offline integration checks | PASS | scripts/validate-room-release.mjs |
| Live Supabase migration | BLOCKED | Not run against live project |
| RLS and private Storage authorization | BLOCKED | Requires authenticated Supabase accounts |
| Multi-account Realtime | BLOCKED | Requires two live sessions |
| Android / installed PWA | BLOCKED | Requires target device |
| Full notes/tasks offline queue | NOT IMPLEMENTED | Those existing handlers still require connectivity |

## Safety note

This release is an additive offline foundation and targeted room repair, not proof that every acceptance criterion in the original request has been completed. Do not describe live cloud, two-account, or physical-device tests as passed until they have actually been run.
