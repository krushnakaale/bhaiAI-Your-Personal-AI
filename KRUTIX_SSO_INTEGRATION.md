# Krutix Tech SSO Integration Specification (Verified Option A Contract)

This document records the exact verified integration contract between **Bhai AI** (`backend/app/services/identity_provider.py`) and **Krutix Tech** (`GET /sso/authorize` and `POST /api/v1/sso/exchange`). No incompatible protocol changes were invented.

---

## 1. Endpoints & Contract Details

### A. Authorization Redirect Endpoint (Browser Front-Channel)
- **Endpoint:** `GET <KRUTIX_BASE_URL>/sso/authorize`
- **Query Parameters:**
  - `client_id` — Registered slug (default `bhaiai-web`, pattern `^[a-z0-9-]{2,64}$`).
  - `redirect_uri` — Must match Bhai AI's exact callback path `/auth/krutix/callback` on an allowlisted origin (`http://127.0.0.1:5173/auth/krutix/callback`, `http://localhost:5173/auth/krutix/callback`, or origins listed in `BHAIAI_CORS_ORIGINS` / `BHAIAI_SSO_REDIRECT_URIS`). No query params or URL fragments permitted.
  - `state` — CSRF protection nonce (`8–500` chars) generated per login attempt by `useAuthStore.ts` and persisted in `window.sessionStorage` (`bhaiai.krutix.oauth_state.v1`).
  - `intent` — `"login"` or `"register"`.
- **Behavior:** Unauthenticated browsers redirect (`302`) to `/login?returnTo=...` or `/register?returnTo=...`. Once signed in, email-verified, and beta-admitted, first-party `bhaiai-web` issues a `120s` SHA-256-hashed single-use code (`OAuthCode`, `grantMode: "sso_secret"`) and redirects to `<redirect_uri>?code=<raw_code>&state=<state>`.

### B. Server-to-Server Code Exchange Endpoint (Back-Channel)
- **Endpoint:** `POST <KRUTIX_BASE_URL>/api/v1/sso/exchange`
- **Required Headers:**
  - `Content-Type: application/json`
  - `X-Krutix-Client-Secret: <KRUTIX_CLIENT_SECRET>` (validated server-side with `timingSafeEqual`; must match `KRUTIX_SSO_CLIENT_SECRET` on Krutix Tech, minimum `16` chars).
- **Request Payload (`z.strictObject`):**
  ```json
  {
    "client_id": "bhaiai-web",
    "code": "<one_time_authorization_code>",
    "redirect_uri": "http://127.0.0.1:5173/auth/krutix/callback"
  }
  ```
- **Success Response (`200 OK`, `Cache-Control: private, no-store`):**
  ```json
  {
    "ok": true,
    "user": {
      "id": "<external_user_id>",
      "name": "Krushna Kale",
      "email": "user@example.com",
      "emailVerified": true,
      "joinedAt": "2026-12-30T10:00:00.000Z",
      "provider": "google"
    }
  }
  ```
  - Never contains `role`, `admin`, `adminVerified`, password hashes, or Krutix session tokens.
- **Verified Error Handling:**
  - `400` (`INVALID_REQUEST` / `INVALID_CODE`) — Invalid JSON, mismatched `redirect_uri` / `client_id`, expired or replayed code.
  - `401` (`UNAUTHORIZED_CLIENT`) — Missing or invalid `X-Krutix-Client-Secret`.
  - `403` (`ACCESS_DENIED`) — Unverified email, suspended user, disabled SSO client, or beta admission blocked.
  - `413` / `415` — Oversized body (> 8192 bytes) or non-JSON content type.
  - `429` (`RATE_LIMITED`) — Throttle triggered (`120` req window on Krutix; `25` req / `60s` on Bhai AI auth routes).
  - `503` (`SSO_UNCONFIGURED` / `SERVER_ERROR`) — Missing secret or maintenance mode.

---

## 2. Bhai AI Validation Rules (`KrutixIdentityAdapter`)

1. Rejects empty or `< 10`-char codes before calling Krutix.
2. Enforces `emailVerified === true`, non-empty `id`, and valid `email` containing `@` (`403` if unverified; `502` if incomplete).
3. Scrubs `KRUTIX_CLIENT_SECRET` via `redact_secrets()` before surfacing any upstream failure message.
4. Enforces `12.0s` upstream request timeout and returns clean HTTP `502` / `504` on unreachable/timeout conditions.

---

## 3. Contract Compatibility Notes & Mismatches

- **Code Length Minimum:** Krutix validates `code` with `z.string().trim().min(10).max(256)`. Bhai AI `KrutixCallbackRequest.code` (`backend/app/schemas/auth.py`) and `KrutixIdentityAdapter.exchange_code` were aligned from `min_length=4` to **`min_length=10`** for exact parity.
- **Production Callback Origins:** Krutix's `BHAIAI_SSO_REDIRECT_URIS` defaults to `http://127.0.0.1:5173/auth/krutix/callback` and `http://localhost:5173/auth/krutix/callback`. Production Vercel/custom Bhai AI URLs must be added to both Krutix (`BHAIAI_SSO_REDIRECT_URIS`) and Bhai AI (`BHAIAI_CORS_ORIGINS`) before deploying.
