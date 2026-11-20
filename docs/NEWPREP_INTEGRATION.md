# NewPrep ↔ Roomora integration guide

This guide is for the NewPrep and Roomora engineering teams. It explains how NewPrep users can enter Roomora with their existing NewPrep identity. Roomora remains a fully independent product: its own frontend, backend, database, auth, deployment and domain.

> **Status:** the Roomora side is **implemented and configurable**, but it **is not connected to NewPrep yet.** We haven't assumed anything about NewPrep's stack. The steps marked **[NewPrep]** need input from the NewPrep team.

---

## 1. The user experience

**Scenario A: independent user.** A student visits Roomora directly, signs up, and uses everything. No NewPrep involvement at all.

**Scenario B: NewPrep user.** A student is signed in to NewPrep and clicks **"Study Rooms — powered by Roomora"**:

1. NewPrep links to `https://<roomora-domain>/connect/newprep?returnTo=/room`.
2. Roomora redirects to NewPrep's sign-in (authorization endpoint) using **OIDC authorization code + PKCE**. The student is already signed in to NewPrep, so this is usually an instant redirect with no prompt.
3. NewPrep redirects back to `https://<roomora-domain>/api/auth/callback/newprep` with a one-time code.
4. Roomora exchanges the code **server-to-server**, verifies the ID token signature against NewPrep's JWKS (issuer, audience, nonce, expiry), and reads the stable subject (`sub`).
5. Roomora finds or creates the Roomora account linked to `(provider = newprep, subject = sub)`, sets its own session cookie, and sends the student to `returnTo`.

The student never registers separately and never shares a password between platforms.

## 2. Security model

| Requirement | How it's met |
|---|---|
| No shared passwords | Pure OIDC federation. Roomora never sees NewPrep passwords, and NewPrep never sees Roomora's. |
| No trust in query-string user ids | The handoff URL carries **no identity at all**. Identity comes only from a signature-verified ID token obtained server-side. `returnTo` is restricted to same-site relative paths. |
| Server-side verification | Code exchange plus ID-token verification (`requireIdTokenVerification: true`), with PKCE and a nonce. |
| No duplicate accounts | NewPrep identities are keyed by `(providerId = 'newprep', accountId = sub)`, which is unique in the `account` table. The same NewPrep user always maps to the same Roomora user. |
| No account collisions / takeovers | Linking to an **existing** Roomora account with the same email happens only if (a) NewPrep asserts `email_verified: true` **and** (b) the existing Roomora account has a verified email (`requireLocalEmailVerified`). An extra database hook refuses to attach an external identity to an unverified password account. Otherwise the student is asked to sign in to Roomora first and link from **Settings → Sign-in methods**. |
| Roomora-native accounts keep working | NewPrep is just one more sign-in method. Removing the env vars disables it without affecting anyone. |
| Optional integration | If `NEWPREP_OIDC_*` isn't set, the NewPrep button is hidden and `/connect/newprep` shows a friendly "not configured" page. |

## 3. What NewPrep needs to provide **[NewPrep]**

1. **An OIDC-compliant identity provider** (or an OAuth 2.0 server that issues OIDC ID tokens) with:
   - a discovery document at `https://<newprep-idp>/.well-known/openid-configuration`
   - `authorization_endpoint`, `token_endpoint`, `jwks_uri`, `issuer`
   - support for the authorization code flow with **PKCE (S256)**
   - optionally an `end_session_endpoint`
2. **A registered client for Roomora:**
   - `client_id` and `client_secret` (confidential client)
   - redirect URI: `https://<roomora-domain>/api/auth/callback/newprep` (plus `http://localhost:3000/api/auth/callback/newprep` for development)
   - allowed scopes: `openid profile email`
3. **ID token / userinfo claims:**
   - `sub` (required): a **stable, never-reused** user id
   - `email` (recommended) and `email_verified` (**true only if NewPrep verified it**)
   - `name` or `preferred_username` (used as the default Roomora display name)
   - for students under 13, NewPrep should consider sending a pseudonymous name and omitting the email
4. **A decision on email linking:** should a NewPrep user whose verified email matches an existing Roomora account be linked automatically? The default is yes, under the conditions in §2.
5. **Embedding (optional):** the NewPrep origin(s) allowed to frame Roomora, if an embedded view is wanted.

If NewPrep uses a hosted identity platform (Auth0, Clerk, Cognito, Firebase/Identity Platform, Keycloak, Supabase Auth, etc.), most of these offer an OIDC provider or "OAuth app" feature that satisfies the list above.

## 4. Roomora configuration

Set these on the Roomora deployment:

```env
NEWPREP_OIDC_DISCOVERY_URL=https://<newprep-idp>/.well-known/openid-configuration
NEWPREP_OIDC_CLIENT_ID=...
NEWPREP_OIDC_CLIENT_SECRET=...
NEWPREP_OIDC_SCOPES="openid profile email"     # optional
NEWPREP_FRAME_ANCESTORS=https://newprep.com     # optional, only for embedded mode
```

Restart Roomora. A **Continue with NewPrep** button appears on the sign-in and sign-up pages, `/connect/newprep` starts the handoff, and existing users can link NewPrep from Settings.

Where it lives in code:

- `src/server/auth.ts`: the `genericOAuth` provider `newprep`, claim mapping, linking rules
- `src/server/env.ts`: configuration parsing
- `src/app/connect/newprep/page.tsx`: the entry route NewPrep links to
- `next.config.ts`: `frame-ancestors` header for embedding

## 5. What NewPrep builds **[NewPrep]**

**Full-page integration (primary, recommended):** a link or button in NewPrep:

```html
<a href="https://<roomora-domain>/connect/newprep?returnTo=/room">Study Rooms — powered by Roomora</a>
```

Useful `returnTo` values: `/room` (personal room), `/dashboard`, `/rooms` (explore), or `/r/<roomId>` for a specific public room. Open it in the same tab or a new one. Do **not** append user ids, emails or tokens.

**Embedded integration (optional):**

```html
<iframe src="https://<roomora-domain>/connect/newprep?returnTo=/room"
        allow="autoplay; clipboard-write" style="width:100%;height:100vh;border:0"></iframe>
```

Caveats:

- `NEWPREP_FRAME_ANCESTORS` must list the NewPrep origin. Roomora then sends `frame-ancestors <origin>` and switches its session cookies to `SameSite=None; Secure; Partitioned`.
- Browsers increasingly block third-party cookies. Partitioned cookies (CHIPS) work in Chromium. Safari and Firefox may still require the student to open Roomora in a new tab, so keep a "Open in new tab" fallback next to the embed.
- Many identity providers refuse to render their login page inside an iframe. The handoff in step 2 is then blocked unless the user is already signed in to Roomora in that partition. For that reason **full-page integration is the primary route**, and embedding is a progressive enhancement.
- On phones, prefer a full-page link: embedded timers plus chat are cramped inside another app's chrome.

## 6. Account lifecycle

| Event | Behavior |
|---|---|
| First NewPrep visit, no Roomora account | A Roomora account is created with a profile, a username derived from `name`, and preferences. |
| First NewPrep visit, verified email matches a verified Roomora account | The NewPrep identity is linked to the existing account. |
| Email matches but either side is unverified | Not linked automatically. The student sees "An account with this email already exists…" and can sign in with their password, then link NewPrep from Settings. |
| Student changes email in NewPrep | No effect. The link is keyed by `sub`, not email. |
| Student deletes NewPrep account | Their Roomora account remains, usable via any other sign-in method. NewPrep can ask Roomora to delete the account (see §7). |
| Signing out | Signing out of Roomora ends the Roomora session only. |

## 7. Future API extension points (not implemented)

These are natural next steps once the identity integration is live. **They are designs, not working features:**

- **Account deletion webhook:** NewPrep `POST`s a signed request (HMAC or a NewPrep-signed JWT) to delete the Roomora account linked to a `sub`.
- **"Rooms for a class" provisioning:** NewPrep creates private Roomora rooms for its courses through a server-to-server API using client-credentials tokens. Invite links are minted per class.
- **Study-time read-back:** with the student's consent, NewPrep reads aggregate focus minutes (`/api/v1/me/stats`) through a token scoped to that user.
- **Back-channel logout:** honor OIDC back-channel logout from NewPrep.

## 8. Testing the integration

1. Register the localhost redirect URI with NewPrep's IdP and set the env vars in `.env`.
2. `npm run dev`, then open `http://localhost:3000/connect/newprep?returnTo=/room`.
3. Confirm: you land in `/room` signed in; **Settings → Sign-in methods** shows NewPrep as connected; signing in again doesn't create a second account (check the `account` table: one `newprep` row per `sub`).
4. Negative tests: tamper with `returnTo=https://evil.example` (Roomora falls back to `/dashboard`); use an unverified-email account with a matching email (linking is refused).
