# Bhai AI Security Verification Summary

## 1. Cookie, Session & CSRF Architecture

- **Cookie Name:** `bhaiai_krutix_session`
- **Same-Origin Deployment (`BHAIAI_CROSS_ORIGIN_COOKIES=false`, default):**
  - `HttpOnly=True`, `SameSite="lax"`, `Secure=True` when `request.url.scheme == "https"` or `X-Forwarded-Proto: https` (`path="/"`).
  - Recommended setup: serve React SPA + FastAPI behind a single reverse proxy (or Vite `/api` proxy locally).
- **Cross-Origin HTTPS Deployment (`BHAIAI_CROSS_ORIGIN_COOKIES=true`):**
  - `HttpOnly=True`, `SameSite="none"`, `Secure=True`, `path="/"`.
  - Applied identically on both `set_cookie` (`/api/auth/krutix/callback`) and `delete_cookie` (`/api/auth/logout`).
- **CORS Policy (`backend/app/main.py`):**
  - `allow_origins = get_cors_origins()`
  - `allow_credentials = ("*" not in allow_origins)` — guarantees credentialed requests **never** combine with wildcard `*`.
- **Frontend Credentials (`frontend/src/services/api.ts`):**
  - Shared `getCredentialsMode()` returns `'include'` when `VITE_API_BASE` is set and `'same-origin'` when proxied, applied uniformly across `requestJson`, `uploadAttachment`, and `streamChat`.
- **CSRF Guard (`security_and_csrf_middleware` in `backend/app/main.py`):**
  - Rejects any mutating (`POST`, `PUT`, `PATCH`, `DELETE`) `/api/` request with HTTP `403` when `Origin` is present and matches neither `get_cors_origins()` nor `same_host`.

---

## 2. File & Attachment Security (`backend/app/services/uploads.py` & `routes.py`)

- **Attachment ID Validation:** Strict `^att_[a-f0-9]{12}$` pattern plus `.resolve().is_relative_to(self._dir.resolve())` check in `_safe_paths()`.
- **File Naming & Types:** Path components stripped via `_sanitize_filename`; strict extension/MIME allowlist + `%PDF` magic check + binary `\x00` guard for text uploads + `15 MB` size cap (`413`).
- **Access & Cache Controls:**
  - `GET /api/uploads/{id}` and `DELETE /api/uploads/{id}` enforce `owner_id == record.owner_id` (`403` on mismatch; `'legacy'` fallback prevents guest reads of unattributed files).
  - Responses include `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`.
  - When `BHAIAI_ACCESS_TOKEN` is enabled in `main.py`, `/api/uploads/` is only reachable with valid `X-BhaiAI-Token` OR an authenticated `bhaiai_krutix_session` cookie (never exposed publicly).
  - Optional `BHAIAI_REQUIRE_AUTH_FOR_UPLOADS=true` rejects unauthenticated `POST /api/uploads` with `401`.
- **Safe Orphan Cleanup:** Deleting/clearing conversations calls `cleanup_unreferenced_for_owner()`, removing only `.bin`/`.meta.json` belonging strictly to that caller's `owner_id` that are no longer referenced in any remaining conversation (never touching `'legacy'` or other users' files).

---

## 3. Credential Isolation, Headers & XSS Hardening

- **Operator Credential Lock (`_require_operator`):** `/api/auth/krutix/secret`, `/api/providers/*/verify|test|key`, and `/api/providers/pollinations/*` return `403` for normal users unless valid `X-Operator-Secret` (`hmac.compare_digest` against `BHAIAI_OPERATOR_SECRET`) or `BHAIAI_ALLOW_UI_CREDENTIAL_MANAGEMENT=true` is set. Dead operator key helpers were removed from the frontend bundle.
- **Minimal Public Diagnostics:** `GET /api/health` omits host filesystem paths (`data_dir`) and OS/CPU/SQLite runtime fingerprints. `GET /api/auth/session` exposes only `{ authenticated, user, sso_configured }`.
- **Rate Limiting:** `SlidingWindowRateLimiter` enforces `25` requests per `60s` per client IP on auth URL, callback exchange, and secret endpoints (`429 RATE_LIMITED`).
- **Response Security Headers (`main.py`):** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(self), geolocation=()`, plus `Cache-Control: private, no-store` on `/api/auth`, `/api/conversations`, `/api/memories`, `/api/usage`, `/api/providers`, `/api/settings`, `/api/projects`, and `/api/uploads`.
- **Markdown XSS Guard (`MarkdownRenderer.tsx`):** `sanitizeMarkdownHref()` permits only `http:`, `https:`, `mailto:`, `#`, and same-origin `/` paths (blocking `//`, `javascript:`, `data:`, and control-character-obfuscated schemes).
