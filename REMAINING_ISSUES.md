# Remaining Issues, Scope Notes & Deployment Checklist

## 1. Checks Not Executed in Automated Offline Suite

- **End-to-End Headless Browser Suite (Playwright):** Playwright is not currently configured in `e:\bhaiAI`, so live real-browser E2E flows across two actual browser windows (`localhost:5173` -> live Krutix server -> callback -> file download) were verified via Vitest + jsdom (mocked `fetch`) and FastAPI `TestClient` + local HTTP mock servers rather than a live Playwright Chromium run.
- **Live Upstream Krutix Server Round-Trip on This Build:** The local Krutix server (`http://localhost:3000`) and production `https://krutix-tech.vercel.app` were not automatically clicked through in a real Chromium browser after this final refactor; backend HTTP endpoints and local mock exchange verified parity against the audited `d:\startUp` SSO contract.
- **Cross-Platform Linux Run:** The codebase supports PBKDF2/HMAC encrypted `credentials.local.json` (`test_cross_platform_local_vault_and_env_fallbacks` passed under monkeypatched POSIX paths), but actual runtime execution occurred only on Windows (`win32`).
- **Commit / Remote Deployment (Strict Rule #13):** No `git push` or remote deployment was performed. Changes remain ready locally in `E:\bhaiAI` awaiting explicit owner review/authorization.

---

## 2. Coordinated External Requirements (Krutix Tech & Hosting)

1. **Before Deploying Bhai AI to a Public URL (e.g., `https://bhaiai.yourdomain.com`):**
   - Add the exact callback URL `<FRONTEND_ORIGIN>/auth/krutix/callback` to **Krutix Tech** env `BHAIAI_SSO_REDIRECT_URIS`.
   - Set matching `KRUTIX_CLIENT_SECRET` (Bhai AI) and `KRUTIX_SSO_CLIENT_SECRET` (Krutix Tech).
   - Set `KRUTIX_BASE_URL=https://krutix-tech.vercel.app` on Bhai AI backend (updating local `http://localhost:3000` dev value when deploying to production).
   - Set `BHAIAI_CORS_ORIGINS=<FRONTEND_ORIGIN>` (explicit origin, never `*` when using cookies).
   - If Frontend and Backend run on **different** domains (`VITE_API_BASE` set), set `BHAIAI_CROSS_ORIGIN_COOKIES=true` and serve both over HTTPS (`SameSite=None; Secure`).
2. **Legacy Pre-Isolation Rows in Local `bhaiai.db`:**
   - Any conversations, memories, projects, settings (`key='default'`), usage logs, or upload `.meta.json` files created before per-user isolation remain quarantined under `'legacy'` so other users or guests never see them.
