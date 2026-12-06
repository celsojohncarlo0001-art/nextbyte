# NEXTBYTE V44 Testing Report

## Checks run

| Check | Status | Result / scope |
|---|---|---|
| Inline JavaScript syntax | PASS | Node.js compiled all 13 non-empty inline script blocks in `index.html`. |
| Auth initialization and redirect checks | PASS | Local harness verified the Supabase client selects `sessionStorage`, enables persisted sessions and callback detection, rejects insecure non-local redirects, sanitizes cancelled OAuth/expired recovery callbacks, and routes a recovery callback URL to password reset. |
| Login/register/OAuth handler checks | PASS | Synthetic mocked Supabase responses covered valid/invalid email login, email-confirmation routing, Google OAuth request options, and that repeated bootstrap calls register one core auth listener. No live account was used. |
| Password recovery/logout handler checks | PASS | Mocked handlers covered reset-email request, successful password update, online sign-out and local-only session cache clearing. |
| Protected-route gate | PASS (local) | Route harness verified signed-out users are redirected from protected pages and password reset requires an active Supabase recovery session. |
| JavaScript file syntax | PASS | `node --check` passed for `room-offline.js`, `sw.js`, and `api/link-preview.js`. |
| Music sync recovery behavior | PASS | Local Node harnesses used synthetic accounts/data and a simulated first-upload network error; verified later tracks still upload, deterministic `upsert` paths are used, the failed track stays pending, foreign-account items are not uploaded, and offline copies with a Storage path are not recovered as pending uploads. |
| Browser/device tests | BLOCKED | No Playwright/Puppeteer/Chromium executable or dependency was available in this environment. No Android device test was run. |
| Supabase schema/RLS/Storage | BLOCKED | Unauthenticated schema/OpenAPI request returned HTTP 401; no authorized project credentials were available. |
| Integration and multi-account tests | BLOCKED | No staging project or separate test accounts were available. |

The simulated upload check is not a real Storage integration test. No test result in this report should be interpreted as verification of live Supabase behavior.

## Authentication acceptance matrix

| Scenario | Status | Evidence / blocker |
|---|---|---|
| New email account registration | PASS (mocked) / BLOCKED (live) | Registration request and confirmation-required routing tested with a synthetic Supabase response. Real email delivery and confirmation link require staging Auth configuration and a test mailbox. |
| Email confirmation | BLOCKED | No staging provider or test mailbox available. |
| Email/password login and incorrect password | PASS (mocked) / BLOCKED (live) | Success/error routing tested with mocked responses only. |
| Logout | PASS (mocked) / BLOCKED (live) | Client sign-out success path exercised with mock Auth. |
| Session restore after refresh | PASS (configuration check) / BLOCKED (live) | Supabase configured with persisted session storage in `sessionStorage`; no real refresh/browser session was available. |
| Google sign-in | PASS (request/callback mock) / BLOCKED (live) | OAuth provider request, redirect destination, and cancellation display logic tested locally; Google/Supabase credentials and callback are not verified. |
| OAuth provider failure/cancellation | PASS (callback mock) / BLOCKED (live) | Cancellation callback sanitized locally; actual provider failure/cancellation was not run. |
| Password recovery | PASS (mocked) / BLOCKED (live) | Reset request and password update handlers exercised with mocks; real email delivery and recovery token were not tested. |
| Protected-page access after logout | BLOCKED (browser) | Client route gate reviewed; no real browser session or RLS-backed authorization test was available. |

## Not tested / remaining verification

Actual login/logout/session restore against Supabase, workspace persistence, Shared Notes/Tasks, room visibility and membership, Realtime, actual file/music/avatar upload and retrieval, whiteboard RLS, offline browser restart/reconnect, PWA installation/update, and responsive browser layouts remain unverified in this environment.

Do not mark offline room synchronization or Supabase integration as fully verified until the migration is validated in staging and the above real-browser/live-backend checks pass. See `NEXTBYTE_DATABASE_MIGRATION_GUIDE.md` for the gated database procedure.
