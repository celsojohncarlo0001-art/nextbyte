# NEXTBYTE V37 — YouTube Music Playlist and Playback Queue

## Implemented

- Added My YouTube Playlist with validation for supported YouTube video, Shorts, live, playlist, youtu.be, and YouTube Music URLs.
- Added metadata lookup through the existing same-origin `/api/link-preview` endpoint, with title/thumbnail fallback when metadata is unavailable.
- Added per-account saved links, duplicate detection, search, sorting, playlist ordering, and recently played history.
- Added Up Next queue with Add to Queue, Play Next, queue position, play, remove, clear, and accessible move controls.
- Added Now Playing controls for play/pause, previous, next, shuffle, and repeat modes.
- Uses the official YouTube IFrame Player API for video/playlist playback and playback-state events; the queue advances after an ended item where the player reports the end event.
- Shows feedback for unsupported, unavailable, private, or non-embeddable videos and when autoplay is blocked.
- Keeps saved links, queue and recent/history state in the existing signed-in `user_workspaces` record. No new table, bucket, SQL, or RLS policy is required.
- Preserves the existing local audio library, `/api/link-preview` endpoint, `vendor/` directory, PWA, and Light/Dark themes.

## Regression checks

- YouTube URL parser: supported formats accepted; unrelated/lookalike hosts and unsafe URL schemes rejected.
- Playlist save: metadata populated when available; repeated video/playlist links deduplicated.
- Queue: append, Play Next, duplicate handling, accessible reorder, and removal pass.
- Playback: mocked IFrame Player API loads videos and playlists, updates playing state, consumes a queued item when it is manually started, and advances to the next queued item on the ended event.
- Repeat-one and recently played/history state pass.
- HTML parsing, JavaScript syntax, service-worker syntax, and manifest JSON checks pass.

## Verification limits

- The browser automation environment blocks page navigation with `ERR_BLOCKED_BY_ADMINISTRATOR`; therefore no full Chromium visual/end-to-end playback test was possible in this environment.
- Player behavior was tested using a mocked YouTube IFrame Player API. Live playback, actual video availability, embed permission, signed-in cross-device workspace synchronization, and Android/PWA autoplay behavior must be verified after deployment using the user's account.
- YouTube may block autoplay, videos may disallow embedding, and YouTube Music-specific URLs are supported only when they resolve to media accepted by the official player. Playback remains inside YouTube's player; no audio extraction or downloading is used.
