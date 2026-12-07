# NEXTBYTE V44 Authentication and Testing Report

## Production/Preview configuration implementation (December 7, 2026)

| Check | Status | Result / scope |
|---|---|---|
| Supabase config generator | PASS (local) | `node tests/supabase-config.test.cjs` ran 12 test cases covering Production, Preview/staging, local Supabase, missing variables, invalid URLs, Preview-to-production rejection, service-role key rejection, and fail-closed browser initialization. |
| Config generation and runtime guard | PASS (mocked) | Generated config initialized the mocked Supabase client only for the matching deployment/project; missing or invalid config did not initialize it. Staging produced a visible indicator. |
| Static production build | PASS (local synthetic config) | `node tests/static-site-build.test.cjs` confirmed the `public/` output includes the app entry, all referenced local assets, and generated `supabase-config.js`; `/api/link-preview` remains at the project root for Vercel function detection. |
| Vercel build wiring | PASS (static config review) | `vercel.json` runs `node scripts/build-static-site.cjs`, sets `public` as the output directory, and marks `supabase-config.js` no-store. No Vercel deployment or dashboard setting was changed or tested. |
| Configured build command | PASS (local synthetic config) | Ran `node scripts/build-static-site.cjs` with synthetic Production values; it generated the configured root `public/` output with all required files. This is not a Vercel CLI/deployment build. |
| Live Production/Preview separation | NOT TESTED | Requires Vercel Production and Preview environment variables, a staging Supabase project, and an authorized deployment followed by browser/network verification. |

## Checks run

| Check | Status | Result / scope |
|---|---|---|
| Inline JavaScript syntax | PASS | Node.js compiled all 13 non-empty inline script blocks in `index.html`. |
| Auth initialization and redirect checks | PASS (source review + mocked) | A validated build-generated config provides the project URL and public browser key; Supabase uses `persistSession`, `autoRefreshToken`, `detectSessionInUrl`, and `sessionStorage`. Mock tests cover insecure redirect rejection and OAuth error cleanup. Browser token persistence is not verified. |
| Authentication regression harness | PASS (mocked) | `node tests/auth-regression.test.cjs` ran eight independent groups; all returned exit code 0. The sign-in mock received the expected plain email and password; credentials are not printed. |
| Login/register/OAuth handler checks | PASS (mocked) | Email and password validation, valid login, unconfirmed-email and invalid-credential messages, duplicate submission suppression, signup confirmation redirect, duplicate account handling, malformed signup response, Google OAuth request/error handling, and reset/update requests were exercised. |
| Auth callback and session handling | PASS (mocked) | OAuth cancellation/error cleanup, a synthetic `getSession()` restoration, one core subscription, and duplicate SIGNED_IN callbacks without redundant workspace loads were exercised. This does not test the Supabase PKCE code exchange or real OAuth state validation. |
| Workspace concurrency and route access | PASS (mocked/local) | Same-account loads coalesce; stale requests cannot overwrite the active account; account-switch save timers are canceled after saving the old account snapshot; switching back before an old request resolves starts a current request; sign-out invalidates stale requests. Route gates were exercised locally. |
| Password recovery/logout handler checks | PASS (mocked) | Reset-email request, successful password update, SIGNED_OUT event cleanup, and recovery-state routing were exercised. |
| Auth form accessibility | PASS (markup/mock) | Password visibility controls render for login, registration, and password recovery fields and update accessible labels/pressed state when toggled. No browser/assistive-technology test was run. |
| Protected-route gate | PASS (local) | Route harness verified signed-out users are redirected from protected pages and password reset requires an active Supabase recovery session. |
| Auth listener and workspace race checks | PASS (mocked) | Duplicate SIGNED_IN callbacks retained one core subscription and did not reload the active user's workspace; same-user concurrent loads coalesced; account switching and SIGNED_OUT invalidated stale requests. |
| JavaScript file syntax | PASS | `node --check` passed for `room-offline.js`, `sw.js`, and `api/link-preview.js`. |
| Build/lint scripts | PARTIAL | The Vercel build command is configured and the generator is tested locally. No package-based lint/build suite exists, and no Vercel deployment build was run. |
| Music sync recovery behavior | PASS | Local Node harnesses used synthetic accounts/data and a simulated first-upload network error; verified later tracks still upload, deterministic `upsert` paths are used, the failed track stays pending, foreign-account items are not uploaded, and offline copies with a Storage path are not recovered as pending uploads. |
| Browser/device tests | BLOCKED | No browser executable or Android device was available; no real browser session was run. |
| Supabase schema/RLS/Storage | BLOCKED | Unauthenticated schema/OpenAPI request returned HTTP 401; no authorized project credentials were available. |
| Integration and multi-account tests | BLOCKED | No staging project or separate test accounts were available. |

The simulated upload check is not a real Storage integration test. No test result in this report should be interpreted as verification of live Supabase behavior.

## Authentication acceptance matrix

| Scenario | Status | Evidence / blocker |
|---|---|---|
| New email account registration | PASS (mocked) / BLOCKED (live) | Registration request includes an allowlisted-return candidate URL; confirmation-required, duplicate-account, malformed response, and duplicate-submit cases were mocked. Real email delivery and confirmation link require staging Auth configuration and a test mailbox. |
| Email confirmation | BLOCKED | No staging provider or test mailbox available. |
| Email/password login and incorrect password | PASS (mocked) / BLOCKED (live) | Success/error routing tested with mocked responses only. |
| Logout and session cleanup | PASS (mocked) / BLOCKED (live) | Client sign-out and SIGNED_OUT state cleanup exercised with mock Auth. |
| Session restore after refresh | PASS (mocked bootstrap) / BLOCKED (browser) | Bootstrap restored a synthetic session returned by mocked `getSession()`; actual Supabase storage behavior and browser refresh were not tested. |
| Google sign-in | PASS (request/error mock) / BLOCKED (live) | OAuth initiation options, callback error cleanup, and provider failure display were mocked. Successful Google consent, PKCE exchange/state validation, callback, and profile creation were not tested. |
| OAuth provider failure/cancellation | PASS (mocked) / BLOCKED (live) | Provider initiation errors are surfaced in the login UI; cancellation callback is sanitized locally. Real provider behavior was not run. |
| Password recovery | PASS (mocked) / BLOCKED (live) | Reset request, recovery session routing, expired link handling, and password update handlers exercised locally; real email delivery and recovery token were not tested. |
| Protected-page access after logout | PASS (local gate) / BLOCKED (live) | Signed-out route guard tested locally; no real browser session or RLS-backed authorization test was available. |
| Profile creation and synchronization | BLOCKED | Signup metadata is supplied to Supabase Auth; the separate `user_profiles` trigger depends on reviewed/applied database setup and was not verified against a live schema. |

## Mock harness failure diagnosis and final run

An earlier bootstrap harness run had this exact fixture error:

```text
ReferenceError: invalidateAuthWorkspaceLoads is not defined
```

The stack pointed to the extracted `SIGNED_OUT` callback in the temporary harness. That harness included `bootstrapAuth()` but did not include or define its current `invalidateAuthWorkspaceLoads()` dependency, so it stopped before testing application behavior. The checked-in test harness extracts the actual invalidation helper from `index.html`.

The latest non-final login/signup run also failed at `tests/auth-regression.test.cjs:248:10`:

```text
AssertionError [ERR_ASSERTION]: repeated registration submissions only send one request
0 !== 1
```

This was another test-fixture error: the preceding password-mismatch case left the synthetic confirmation field set to the mismatching value, so the app correctly rejected the next registration before sending a request. The fixture now restores the matching confirmation value; the complete rerun passed.

A subsequent session/logout harness run failed with `AssertionError: sign-out handler must clear the local authenticated state` (`true !== false`). The fixture extracted `bootstrapAuth()` but did not evaluate the current workspace-invalidation helper. The mocked `SIGNED_OUT` callback therefore threw before clearing state; the application handler caught the callback error as part of the test action. The fixture now evaluates the helper before bootstrap, and the logout flow passes.

The corrected independent groups all completed:

| Test group | Result |
|---|---|
| login/signup | PASS — exit code 0 |
| OAuth and recovery | PASS — exit code 0 |
| auth callback handling | PASS — exit code 0 |
| session restoration | PASS — exit code 0 |
| workspace concurrency | PASS — exit code 0 |
| rapid account switching | PASS — exit code 0 |
| protected-route handling | PASS — exit code 0 |
| accessible password visibility | PASS — exit code 0 |
| Overall | PASS — exit code 0 |

Earlier ad-hoc harness runs also failed from fixture mistakes, not Supabase responses:

- `ReferenceError: UI is not defined` — the harness used `UI` shorthand without defining that fixture variable.
- `ReferenceError: doLogout is not defined` — the extracted source range ended before `doLogout`.
- `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal: actual 'member@example.test', expected 'new@example.test'` — the test changed its expected email but left the mocked login form's email at the previous value.

Those cases were corrected by using current function boundaries, explicit mocks, plain test addresses, and the correct login mock signature.

The expanded tests then reproduced two actual account-switch defects:

- The workspace concurrency group failed because switching accounts did not cancel pending `saveTimer`/`SAVE_TIMER` callbacks. Since those callbacks read the mutable global workspace when they fire, they could persist the newly switched account's empty/default state. The fix snapshots the previous account's current note/workspace locally, cancels both timers, clears dirty-note state, and replaces the in-memory UI state before loading the new account.
- The rapid account-switch test failed with `AssertionError: returning to an account must not reuse its now-stale in-flight request` (`actual 1`, `expected 2`). The per-user coalescing map reused an old user's request after another account advanced the workspace epoch. Load records now carry their epoch; only current-epoch requests are coalesced, and stale records cannot prevent a fresh request.

After both fixes, all eight test groups passed. The group results are mocked/local only and do not establish live Supabase behavior.

## Not tested / remaining verification

Actual login/logout/session restore against Supabase, workspace persistence, Shared Notes/Tasks, room visibility and membership, Realtime, actual file/music/avatar upload and retrieval, whiteboard RLS, offline browser restart/reconnect, PWA installation/update, and responsive browser layouts remain unverified in this environment.

Do not mark offline room synchronization or Supabase integration as fully verified until the migration is validated in staging and the above real-browser/live-backend checks pass. See `NEXTBYTE_DATABASE_MIGRATION_GUIDE.md` for the gated database procedure.
