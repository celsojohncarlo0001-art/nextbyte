# NEXTBYTE — Academic Collaboration Environment

NEXTBYTE is a mobile-first academic workspace built with HTML, CSS, JavaScript, and Supabase. The project is a single-page web app that can be deployed as a website or installed as a Progressive Web App (PWA).

## Included features

- Home dashboard and bottom navigation
- Study Hub, subjects, materials, syllabus attachments, notes, and tasks
- Study Rooms, room chat, shared tasks, shared notes, shared files, and member information
- Lock-In Workspace and focus status
- Music library, YouTube playlist, queue, and playback history
- Quiz Builder and practice participation
- Multi-board whiteboards
- Profile, settings, notifications, and cloud file manager
- Supabase authentication, cloud workspace persistence, local snapshots, and PWA installation

## V41 room improvements retained

- Public Study Room member names and supported profile avatars are resolved from `user_profiles.id`; the membership table continues to use `study_room_members.user_id`.
- Member names use the saved display name, then username, then a neutral `Member` fallback. Email addresses are not used as room-member labels.
- Study Room Files uses presentation-only category folders. Existing files stay in the same private Storage bucket and retain their original paths.
- New shared-whiteboard strokes, clears, undo, and redo actions are stored as append-only rows in `study_room_board_events`. Existing `study_room_boards.image_data` is retained as the starting image.
- The whiteboard uses stable drawing coordinates while the canvas scales responsively.
- The PWA app-shell cache has been bumped so installed clients can fetch this corrected build.

## Deploying the website

Deploy this project root on Vercel. Its build generates the complete static website in the configured `public/` output directory, while the `/api/link-preview` serverless function remains at the repository root. Vercel must run the checked-in build command; see `NEXTBYTE_AUTH_SETUP.md` for Production/Preview environment variables and local setup. Other static hosts must publish the generated `public/` directory and separately support the API endpoint if link previews are needed.

## V44 repair

- Profile editing now includes real image upload, preview, validation, and account metadata synchronization.
- The `NEXTBYTE_UPLOAD_STORAGE_FIX.sql` migration creates private study/music buckets and a public, user-owned `user-avatars` bucket.
- Local music additions remain playable and are queued for automatic cloud upload when connectivity returns.
- Pending profile pictures are cached locally and retry automatically after reconnect.
- The room-offline runtime has corrected route and offline guard initialization for reliable PWA startup.

## Supabase and security notes

- `supabase-config.js` is a fail-closed placeholder replaced by the Vercel build with validated public project configuration. Production and Preview must have separate Vercel-scoped Supabase URL/publishable-key values. Never place a service-role or secret key in browser files.
- Keep private Storage buckets private. Do not make room or personal file buckets public to work around access errors.
- The V41 SQL migration is `NEXTBYTE_V41_PROFILE_AND_WHITEBOARD_EVENTS_MIGRATION.sql` (singular `PROFILE`). It expects `user_profiles.id`, `study_room_members.user_id`, and the existing Study Room tables/helpers. It does not recreate the base room schema.
- Do not use an older V41 migration that expects `user_profiles.user_id`; that file has been removed from this package.
- Back up the Supabase database before applying migrations and run only the migrations that are not already installed.

## Verification limits

The delivered source passes static JavaScript syntax checks, manifest parsing, and ZIP integrity checks. This environment did not connect to the live Supabase project, deploy to Vercel, or run a physical Android device test. Live RLS, Storage, Realtime, and two-account behavior must be verified in the owner's project before public release. See `TESTING_REPORT_NEXTBYTE_V41_REBUILD.md`.
