# NEXTBYTE Email and Google Authentication Setup

This guide documents Supabase Auth and deployment configuration. The application code does not change Supabase or Vercel dashboard settings.

## Deployment-specific Supabase configuration

`public/` is the Vercel output directory. `vercel.json` runs `node scripts/build-static-site.cjs`, which copies the complete root-level web app into `public/` and generates `public/supabase-config.js` as part of the same build. The `/api/link-preview` function remains at the project-root `api/` directory and is deployed by Vercel separately. The checked-in root `supabase-config.js` is only a fail-closed placeholder. The build requires valid configuration and fails if values are missing, malformed, or point at the wrong project. It has no production fallback.

Set these variables in the Vercel project settings without placing values in Git:

| Variable | Production scope | Preview scope |
|---|---|---|
| `NEXTBYTE_SUPABASE_URL` | Production Supabase project URL | Separate staging Supabase project URL |
| `NEXTBYTE_SUPABASE_ANON_KEY` | Production publishable/anon key | Staging publishable/anon key |
| `NEXTBYTE_SUPABASE_EXPECTED_PROJECT_REF` | Optional; if set, must match production | Required; exact staging project reference |

Vercel supplies `VERCEL_ENV`. The build enforces the known production project reference for Production. Preview builds require `NEXTBYTE_SUPABASE_EXPECTED_PROJECT_REF`, reject the production reference, and require the URL hostname to match that exact staging reference. Preview cannot use the local Supabase endpoint. The public environment marker is generated with the config and a visible `STAGING` banner is shown for Preview/staging builds.

Only the publishable/anon key is emitted in browser config. The generator rejects service-role/secret keys, and no credentials are printed in build errors. A publishable/anon key is public by design; RLS and Supabase Auth remain responsible for access control.

The existing project is static HTML/JavaScript, so Vercel environment variables are only available during the build; the browser cannot read Vercel's server environment directly. Keep the `vercel.json` build command and `public` output directory enabled. A static host must run this build and publish `public/`; a host that skips the build will serve the placeholder and authentication will remain disabled.

### Local development

The generator does not read `.env` files. Export its variables in the terminal running it. For Supabase CLI at its standard local endpoint, use `NEXTBYTE_SUPABASE_EXPECTED_PROJECT_REF=local`, `VERCEL_ENV=development`, the local URL, and the local publishable/anon key. For local development against staging, use the staging URL/key and exact staging project reference instead. Never point local or Preview builds at Production.

The static build writes its generated files to the ignored `public/` directory. Do not commit generated environment-specific output.

### Verify deployment separation

After an authorized deployment, inspect the browser console without printing the key:

```js
({
  environment: window.NEXTBYTE_SUPABASE_CONFIG?.environment,
  projectRef: window.NEXTBYTE_SUPABASE_CONFIG?.projectRef,
  isStaging: window.NEXTBYTE_SUPABASE_CONFIG?.isStaging
})
```

Preview must report `preview`, the staging reference, and `isStaging: true`; Production must report `production` and the production reference. Confirm Supabase Auth/database requests in the Network panel go only to that same project host. The generated config response is marked `no-store` and is excluded from the service-worker cache.

## Email and password

In Supabase Dashboard → Authentication → Sign In / Providers:

1. Enable the Email provider.
2. Set the minimum password length and password policy appropriate for the project. NEXTBYTE requires at least 8 characters in its registration and reset forms; Supabase remains the authority and may enforce a stronger policy.
3. Decide whether email confirmation is required. If it is enabled, users must confirm through the Supabase email before they can sign in. The application does not bypass confirmation.
4. Configure the email templates and SMTP/delivery settings. Use a test account and verify the link arrives and returns to the application.
5. Test password recovery; NEXTBYTE redirects the reset email to the current HTTPS application URL (or localhost during local development), then requires a valid recovery session before accepting a new password.

## Google OAuth provider

1. Create/configure a Google OAuth client in Google Cloud.
2. In Google Cloud's authorized redirect URIs, add the Supabase callback for the project being configured:

   `https://ueapykfpzpslmchixtdl.supabase.co/auth/v1/callback`

   For staging, use `https://<STAGING_PROJECT_REF>.supabase.co/auth/v1/callback` instead. A separate Google OAuth client for staging is recommended.
3. Enter the matching client ID and secret in the Google provider settings of the corresponding Supabase project. Use the staging OAuth client only in staging. Keep client secrets in Supabase only; never commit them or put them in Vercel frontend variables.
4. Enable Google in each project where it is needed and test the consent and account-selection flow with a synthetic account.

## Site URL and redirect allowlist

In each Supabase project's Authentication → URL Configuration:

- Set Production **Site URL** to `https://nextbyte-mu.vercel.app/`.
- Set the staging project's **Site URL** to the stable staging origin. Add the exact production URL only to Production's **Redirect URLs**, and the exact staging URL only to the staging project's allowlist. The client computes redirects from the active page's origin and pathname.
- For local development, separately allowlist the exact local origin/path, such as `http://localhost:5173/` or `http://127.0.0.1:5173/`, using the actual local server port.
- Do not add broad wildcard hosts. Keep each project's redirect destinations limited to its trusted site and developer localhost URLs.

The client uses `window.location.origin + window.location.pathname` as its redirect destination. It rejects non-HTTPS locations except localhost. Supabase still enforces the project redirect allowlist.

## Session storage and refresh behavior

NEXTBYTE enables Supabase session persistence and token refresh, using browser `sessionStorage` rather than `localStorage` for Auth tokens. A session is restored after a page refresh in the same tab, and OAuth redirects return in that tab. Closing the tab ends that browser-storage session; users may need to sign in again. On upgrade, the app removes the standard Supabase Auth token key from `localStorage`, so an existing session may require a one-time sign-in.

The app also stores a last-account ID marker and account-scoped offline workspace snapshots for offline UX. These are not authentication tokens and do not authorize server access; Supabase Auth and database/storage RLS remain authoritative. If the Supabase SDK cannot load while offline, sign-out clears this tab's cached Supabase session and account marker locally; the app reports that account services require reconnecting.

## Verification without production changes

Use a staging Supabase project and synthetic accounts to test:

- Registration with email confirmation both enabled and disabled.
- Email login, incorrect password, logout, and refresh restoration.
- Google sign-in, user cancellation, failed provider setup, and allowed redirects.
- Password reset email, valid recovery link, expired/invalid recovery link, and password update.
- Access to protected app routes after logout.

Use Supabase Auth logs and sanitized error messages for diagnosis. Never share passwords, access tokens, refresh tokens, Google client secrets, or service-role keys. Do not modify production Auth settings until the project owner approves the exact configuration.
