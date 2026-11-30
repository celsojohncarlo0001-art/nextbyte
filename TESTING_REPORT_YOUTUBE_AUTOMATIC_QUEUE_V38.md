# NEXTBYTE V38 — YouTube Automatic Queue Transition Repair

## Issue investigated

The existing queue advanced from the YouTube IFrame Player API's ended event, but the path to the next track was vulnerable to competing player commands. Starting a queued track updated state and rendered the app before the autoplay load was issued. That render invoked `restoreIframes()`, which could independently cue the same track while the queue transition was trying to load it for playback. The media host was also reduced to a 1×1 offscreen element whenever the user navigated away from Music, which could interfere with continued playback in some browser/device combinations.

## Repairs applied

- Mark a track's autoplay request as pending before rendering so `restoreIframes()` cannot race a queue transition with a cue-only command.
- When the existing YouTube player is ready, issue `loadVideoById()` or `loadPlaylist()` before rendering the updated Now Playing and Up Next interface.
- Keep the player instance in the existing body-level media host and preserve a stable 320×180 iframe size while the YouTube mini-player is active on other app routes.
- Add a monotonically increasing play-request ID so stale asynchronous player initialization callbacks cannot replace a more recent user selection.
- Add an ended-transition lock to prevent duplicate ended events from consuming multiple queue entries before the next video reports PLAYING.
- Clear transition state when playback starts, autoplay is blocked, or a player error occurs.
- Keep the existing queue order, Play Next behavior, history, recent-played state, player controls, local audio library, and saved workspace model.
- Bump the service-worker app-shell cache to `nextbyte-pwa-v38-youtube-autoplay-queue-transition`.

## Verification performed

- All 12 inline JavaScript blocks in `index.html` passed `node --check`.
- `sw.js` and `api/link-preview.js` passed `node --check`.
- A mocked IFrame Player API transition harness passed:
  - Automatic A → B → C → D progression.
  - Each queue item is removed once and in the correct order.
  - Duplicate ended notifications do not double-advance.
  - The render/restore hook does not cue over an autoplay load.
- The updated archive was reopened and checked after packaging.

## Verification limitations

This environment does not provide a live authenticated browser session for the deployed NEXTBYTE site, so actual YouTube video playback on Android Chrome, installed PWA, or desktop browsers was not verified. The test harness confirms the app's event/state transition logic with a mocked IFrame Player API; it does not prove that a particular YouTube video permits embedding or that a browser/device will permit autoplay. YouTube's own embed restrictions and browser autoplay policies still apply. When autoplay is blocked, NEXTBYTE retains its explicit Play fallback notification.

## Preservation

No Supabase schema, table, bucket, RLS policy, saved playlist data model, or SQL migration was changed. No website redesign was performed.
