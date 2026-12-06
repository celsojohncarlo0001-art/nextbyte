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

