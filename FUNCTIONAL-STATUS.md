# bhaiAI — Functional Status (Single Source of Truth)

**Last Updated:** 2026-12-22  
**Current Active Milestone:** **Cloud AI Integration — Google Gemini Primary**  
**Architecture Constraint:** Cloud-based AI only (Ollama & local model downloads removed).

---

## Provider Integration Status

| Provider | Role | Status | Details |
|---|---|---|---|
| **Google Gemini API** | Primary Cloud AI | **Implemented (Awaiting Live User Key Verification)** | Dynamic model discovery (`/v1beta/models`), DPAPI encrypted key store, live key verification & saved-key `Test Connection`, SSE streaming, rate-limit `429` free-tier fallback, paid-model approval guard, Stop, Regenerate, Edit & Resend, SQLite token usage tracking. |
| **Groq API** | Secondary Cloud AI | **Queued (Next)** | Will be implemented only after live Gemini AI chat is verified. |
| **OpenRouter API** | Secondary Cloud AI | **Queued (Next)** | Will be implemented only after live Gemini AI chat is verified. |

---

## Verification Matrix

- **Backend (`pytest -v`):** Covers health, SQLite settings persistence/migration, concurrent startup locking, DPAPI credential encryption/redaction, dynamic Gemini model discovery & free/paid ranking, paid-model approval guard, saved-key connectivity testing, SSE streaming with custom instructions/history, SQLite token usage logging, `429` free-tier fallback, timeout handling, and mid-stream cancellation.
- **Frontend (`vitest run`, `eslint .`, `vite build`):** Covers unconfigured Gemini prompt, zero Ollama references, SSE streaming, Regenerate & Edit/Resend branching, Markdown/code/KaTeX/table rendering.
- **Playwright E2E (`e2e/verify_gemini_cloud.mjs`):** Verifies unconfigured prompt -> Settings Gemini key verification & `Test Connection` -> streaming Markdown + syntax highlighted Python code + token counter -> Regenerate `2/2` -> Stop Generation `Stopped` -> Mobile `390×844` layout with zero console/HTTP/page errors.

---

## Blocked / Pending User Action

- **Live Google Gemini Verification:** No `GEMINI_API_KEY` is currently configured on this machine. Open `http://127.0.0.1:5173/`, go to **Settings -> AI Models**, paste your Gemini API key, click **Verify & Save**, and send a message to confirm live Gemini communication before unlocking Groq & OpenRouter.
