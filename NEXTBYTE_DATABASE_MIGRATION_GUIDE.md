# NEXTBYTE V44 Database Migration Guide

## Status

`NEXTBYTE_V44_SECURITY_SYNC_REPAIR.sql` is prepared only. It has not been run against staging or production. The live schema and policy catalog could not be inspected because the available Supabase schema request returned HTTP 401.

## Before applying

1. Confirm this SQL matches the actual room schema and review every existing `study_rooms` and `study_room_board_events` policy in Supabase.
2. Verify the expected `study_rooms` visibility columns, `study_room_boards`, `user_id` types, RLS configuration, and helper functions exist. The migration includes preflight checks, but they do not replace a schema review.
3. Back up the target database and record the current migration version and policy definitions.
4. Apply to a disposable/staging project first. Test owner, member, and non-member behavior, including private/public room creation and whiteboard stroke, clear, undo, and redo.
5. Check the preflight query for duplicate non-null mutation IDs. Resolve duplicates only after a backup and explicit review.
6. Obtain explicit owner authorization before production application. This migration must not be run on production by this agent without that approval.

## What the SQL changes

- Adds nullable `client_mutation_id` UUID columns to room messages and whiteboard events.
- Adds unique `(user_id, client_mutation_id)` indexes. Existing rows with NULL IDs remain valid.
- Replaces the known recursive whiteboard INSERT policy with a non-recursive permissive policy and adds a restrictive validation policy. Undo/redo remains limited to the caller's own stroke/clear event on the same board and room.
- Adds a restrictive room INSERT boundary to ensure legacy permissive policies cannot bypass the existing room-creation rules. It does not remove unknown policies.
- Adds comments to describe the mutation ID columns.

The migration does not change application records, Storage buckets, Auth settings, or unrelated policies.

## Staging validation

After applying in staging, run the verification queries at the end of the SQL file and inspect the resulting complete policy set. Exercise:

- Valid owner creation of a private and public room.
- Rejection of non-owner or invalid room creation.
- Valid whiteboard stroke/clear and own-event undo/redo.
- Rejection of another user's undo/redo target and mismatched board/room.
- Repeated message and whiteboard submissions with the same account-scoped mutation ID; exactly one row should exist.
- Room membership changes while offline operations are queued; unauthorized operations must remain unsynced.

Only proceed to production if all checks pass and project owners approve.

## Rollback and recovery

The migration is transactional; any SQL error before `COMMIT` should roll back that run. For changes already committed, first disable the dependent client release or restore the pre-migration backup according to the project's incident process. Do not automatically drop the new columns or indexes: client mutation IDs may already have been written and dropping them would discard idempotency records. Policy rollback must restore the exact pre-migration policy definitions from the saved policy catalog; do not remove restrictive controls blindly. The helper function can be removed only after confirming no active policy references it.

## Related Storage SQL

`NEXTBYTE_UPLOAD_STORAGE_FIX.sql` is separate from V44 and must also be checked against the live Storage bucket catalog before use. It alters personal bucket settings/policies and creates the avatar bucket only when absent. In particular, verify existing avatar bucket visibility and object contents before choosing a public/private configuration; this guide does not authorize applying that SQL to production.
