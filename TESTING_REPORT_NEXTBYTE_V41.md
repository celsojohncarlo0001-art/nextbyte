# NEXTBYTE V41 — Testing Report

**Base package:** NEXTBYTE V40  
**Updated project:** NEXTBYTE V41  
**Test date:** 6 December 2026

## Implemented

- Shared Notes Preview and Replace File actions now have separate accent colors and mobile-safe layout styling.
- Study Room Files now opens to a folder overview. Files and links are rendered only inside the selected category; All Files contains the unique file/link entries. Upload File and Add Link are grouped beside each other.
- Info now resolves room member names through a room-scoped profile table, without exposing or displaying email addresses as the member label. Public Lock-In activity and private-room tools/actions are preserved.
- Whiteboard drawings are recorded as append-only room-scoped events and replayed over the prior saved board image. Failed operations remain queued on screen for a retry.
- Service-worker cache key and About version label were updated for V41.

## Checks performed

| Check | Result | Method / scope |
|---|---|---|
| HTML structure parse | Passed | Parsed the updated `index.html`; no unmatched open tags were reported by the parser. |
| Inline JavaScript syntax | Passed | Node.js syntax check on all 13 inline JavaScript blocks. |
| File-folder rendering | Passed | Node test harness verified folder-only overview, PDF and Links filtering, All Files inclusion/deduplication, and upload/link controls. |
| Browser UI smoke test | Passed | Chromium at 390 × 844 using `page.set_content` and a mocked Supabase client. |
| Shared Notes action colors | Passed | Browser-computed Preview blue `rgb(37, 99, 235)` and Replace File teal `rgb(15, 118, 110)`. |
| File navigation and controls | Passed | Browser test verified folder-only overview, category filtering, Back to folders, and Upload File/Add Link placement. |
| Info member-name rendering | Passed | Mock profile lookup verified the saved display name, no email label, public Lock-In section, and private-room tools/actions. |
| Whiteboard draw and replay | Passed in mock test | Browser test drew a pointer stroke, verified visible canvas pixels, inserted one event into the mocked backend, remounted the board, and verified the stroke was replayed. |
| Browser page errors | Passed | No uncaught browser page errors in the smoke test. |

## Not verified in this environment

The browser test used a mocked Supabase client. It does **not** establish that the following have been tested against the user's live project:

- Execution of the V41 SQL migration against the user's Supabase schema.
- Actual authenticated Supabase RLS behavior for public and private rooms.
- Actual uploads, signed URL preview/download, and link persistence in the live Storage/database.
- Realtime drawing synchronization between two real authenticated devices.
- Whiteboard persistence after refresh against the live event table.
- Physical Android device behavior or a production deployment.

The SQL migration was reviewed but not executed against a live database in this environment.

## Required setup before live testing

Run `NEXTBYTE_V41_PROFILES_AND_WHITEBOARD_EVENTS_MIGRATION.sql` in Supabase SQL Editor **after** the existing room setup / `NEXTBYTE_ENHANCEMENTS.sql` has been applied. The migration is required for the `user_profiles` lookup and persistent Whiteboard event history.

Then deploy V41 and test with two authorized accounts in a public room, plus the owner account in a private room. Verify the same Whiteboard drawings remain after leaving and reopening the room.

## Current limitations / risk notes

- Until the migration is run, Info may show the neutral `Member` fallback when no existing display name/username is available, and new Whiteboard event writes will fail with an on-screen sync warning. The prior saved board image is retained.
- Whiteboard operations are appended to a history table. Very long-running boards may accumulate many event rows; current replay fetches history in pages of 500.
- No live Supabase, multi-account, storage, or physical-device test is claimed here.
