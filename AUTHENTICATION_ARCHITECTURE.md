# Bhai AI Authentication Architecture

## 1. Identity Provider Abstraction (`backend/app/services/identity_provider.py`)

Bhai AI decouples local user management and session security from any external identity vendor through `IdentityProviderAdapter`:

- **`ExternalIdentity` dataclass:** Holds strictly minimal verified identity claims:
  - `external_id: str`
  - `name: str`
  - `email: str`
  - `email_verified: bool`
  - `provider: str`
  - `joined_at: str`
- **`IdentityProviderAdapter` (`Protocol`):** Defines `provider_slug`, `is_configured`, `validate_redirect_uri`, `build_authorize_url`, and `exchange_code`.
- **`KrutixIdentityAdapter`:** Concrete adapter implementing Krutix Tech's verified Option A SSO protocol while keeping all Krutix URLs, headers, and payload knowledge isolated inside one module.

---

## 2. Independent Bhai AI Session Lifecycle (`backend/app/services/krutix_auth.py`)

`IdentitySessionRepository` (aliased as `KrutixAuthRepository` for internal compatibility) manages Bhai AI's own database records and sessions:

1. **Local User Mapping (`krutix_users` table in `backend/app/db/__init__.py`):** Maps verified external identity (`id`, `name`, `email`, `email_verified`, `provider`, `joined_at`, `last_login_at`). Passwords and Krutix cookies/tokens are never stored.
2. **Independent Session Tokens (`user_sessions` table):**
   - Generates `32`-byte cryptographically random token (`secrets.token_urlsafe(32)`).
   - Stores **only** its SHA-256 `token_hash` (64 hex chars), bound to `user_id`, with `14`-day `expires_at` TTL.
   - Delivers raw token strictly inside an `HttpOnly` cookie (`bhaiai_krutix_session`).
3. **Verification & Expiration (`get_user_for_session`):**
   - Hashes incoming cookie token with SHA-256 and queries `user_sessions`.
   - Automatically deletes expired session rows (`expires_at <= now_utc`) and rejects them (`None` -> `"guest"`).
   - `purge_expired_sessions()` provides explicit bulk expiry cleanup.
4. **Logout (`POST /api/auth/logout`):**
   - Revokes the session token row in SQLite (`DELETE`) and clears the `bhaiai_krutix_session` cookie with matching `path`, `samesite`, `secure`, and `httponly` flags.
5. **Security Audit Logging (`bhaiai.security` logger):**
   - Records `sso_session_created`, `sso_callback_failed`, `session_revoked`, `operator_denied_*`, `attachment_forbidden`, and `attachment_delete_forbidden` without logging tokens, client secrets, auth codes, or message content.

---

## 3. Minimal Frontend Session Contract

`GET /api/auth/session`, `POST /api/auth/krutix/callback`, and `POST /api/auth/logout` return strictly `KrutixAuthStatusResponse`:

```json
{
  "authenticated": true,
  "user": {
    "id": "usr_...",
    "name": "Krushna Kale",
    "email": "user@example.com",
    "email_verified": true,
    "provider": "google",
    "joined_at": "2026-12-30T10:00:00.000Z",
    "last_login_at": "2026-12-30T10:00:00.000Z"
  },
  "sso_configured": true
}
```

Internal endpoint URLs, client IDs (`bhaiai-web`), client secrets, and admin controls are never returned in session responses or rendered in client UI.

---

## 4. End-to-End Authentication Sequence

```text
Browser (Bhai AI SPA)                  Bhai AI Backend (FastAPI)               Krutix Tech (External IdP)
        |                                         |                                      |
        |-- GET /api/auth/krutix/url ------------>|                                      |
        |   (intent, redirect_uri, state nonce)   |-- validates origin + callback path   |
        |<-- 200 { authorize_url } ---------------|                                      |
        |                                                                                |
        |== Browser Top-Level Navigation: GET /sso/authorize ===========================>|
        |   (client_id, redirect_uri, state, intent)                                     |
        |                                         [User logs in / approves on Krutix]    |
        |<== 302 Redirect: /auth/krutix/callback?code=<120s_one_time>&state=<nonce> =====|
        |                                                                                |
  [Verifies CSRF state in sessionStorage]                                                |
        |                                                                                |
        |-- POST /api/auth/krutix/callback ------>|                                      |
        |   { code, redirect_uri }                |-- POST /api/v1/sso/exchange -------->|
        |                                         |   Header: X-Krutix-Client-Secret     |
        |                                         |   Body: { client_id, code, redirect }|
        |                                         |<-- 200 { ok: true, user: {...} } ----|
        |                                         |                                      |
        |                                   [Validates emailVerified & fields]           |
        |                                   [Stores SHA-256 hash in user_sessions]       |
        |<-- 200 + Set-Cookie: bhaiai_krutix_session (HttpOnly) -------------------------|
```
