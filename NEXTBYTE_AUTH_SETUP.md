# NEXTBYTE Email and Google Authentication Setup

This guide documents the Supabase Auth configuration needed by `index.html`. The application code does not change Supabase production settings.

## Supabase URL and public client key

`supabase-config.js` must contain the project URL and the publishable/anon key only. Never put a `service_role` key, Google client secret, or other private credential in frontend code or Git.

## Email and password

In Supabase Dashboard → Authentication → Sign In / Providers:

1. Enable the Email provider.
2. Set the minimum password length and password policy appropriate for the project. NEXTBYTE requires at least 8 characters in its registration and reset forms; Supabase remains the authority and may enforce a stronger policy.
3. Decide whether email confirmation is required. If it is enabled, users must confirm through the Supabase email before they can sign in. The application does not bypass confirmation.
4. Configure the email templates and SMTP/delivery settings. Use a test account and verify the link arrives and returns to the application.
5. Test password recovery; NEXTBYTE redirects the reset email to the current HTTPS application URL (or localhost during local development), then requires a valid recovery session before accepting a new password.

## Google OAuth provider

1. Create/configure a Google OAuth client in Google Cloud.
2. In Google Cloud's authorized redirect URIs, add the Supabase callback:

   `https://ueapykfpzpslmchixtdl.supabase.co/auth/v1/callback`

3. Enter the Google client ID and client secret in Supabase Dashboard → Authentication → Sign In / Providers → Google. Keep the client secret in Supabase only; never commit it.
4. Enable Google in Supabase and test the consent and account-selection flow with a synthetic account.

## Site URL and redirect allowlist

In Supabase Dashboard → Authentication → URL Configuration:

- Set **Site URL** to the canonical production origin, for example `https://your-real-domain.example/`. Replace the example with the actual hosting URL.
- Add the exact production callback destination used by NEXTBYTE to **Redirect URLs**: the production origin plus the deployed `index.html` pathname (commonly `https://your-real-domain.example/` or `https://your-real-domain.example/index.html`).
- For local development, separately allowlist the exact local origin/path, such as `http://localhost:5173/` or `http://127.0.0.1:5173/`, using the actual local server port.
- Do not add broad wildcard hosts. Keep allowed redirect destinations limited to trusted HTTPS production hosts and developer localhost URLs.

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
