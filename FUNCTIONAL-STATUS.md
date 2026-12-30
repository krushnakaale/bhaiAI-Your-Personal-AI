# bhaiAI — Functional Status (Single Source of Truth)

**Last Updated:** 2026-12-30  
**Current Active Milestone:** **KRUTIX Tech Exclusive SSO Login/Register + Live Web Search Grounding + Persistent Chat URLs + Authorized Project Workspace + Personal Memory + Voice TTS + Multi-Provider Cloud AI**  
**Architecture Constraint:** Cloud-based AI only (Ollama & local model downloads removed).

---

## Provider & Studio Integration Status

| Provider / Module | Role | Status | Details |
|---|---|---|---|
| **Google Gemini API** | Primary Multimodal Cloud AI | **Implemented & Tested** | Dynamic model discovery (`/v1beta/models`), encrypted key storage, live verify & `Test Connection`, fast SSE streaming, multimodal image/PDF/audio/text attachments, **Live Web Search grounding (`google_search` tool + SSE `sources` citations)**, `429`/retired free-tier fallback, paid-model guard, Stop, Regenerate, Edit & Resend, SQLite token usage. |
| **Groq API** | Fast Cloud Inference | **Implemented & Tested** | Dynamic `/models` discovery, `gsk_...` credential verification/test/remove, SSE streaming via unified OpenAI-compatible adapter, multimodal image URLs + text attachments, `429` fallback, Stop & SQLite token tracking. |
| **OpenRouter API** | Multi-Model Cloud Router | **Implemented & Tested** | Dynamic `/models` discovery with free-tier (`:free` / zero-cost pricing) detection, paid-model approval guard, SSE streaming, `429` fallback, Stop & SQLite token tracking. |
| **Image Studio** | Visual Generation | **Implemented & Tested** | Natural image intent detection + `Create image` mode, Gemini Prompt Director (multi-language enhancement), Nano Banana + Pollinations Studio / Free Classic fallback, aspect ratio & HD controls, gallery preview, Regenerate & Tweak. |
| **Deployment & Cross-Platform Vault** | Cloud Hosting Support | **Implemented & Tested** | Windows DPAPI + Linux HMAC-encrypted credential vault (`credentials.local.json`), env fallbacks (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`), configurable `BHAIAI_CORS_ORIGINS`, `VITE_API_BASE` origin resolver, optional `BHAIAI_ACCESS_TOKEN`, SPA static serving, `render.yaml`, `backend/Dockerfile`, and `frontend/vercel.json`. |
| **SQLite Conversation Sync** | Backend History & Migration | **Implemented & Tested** | Non-temporary conversation trees persisted in backend SQLite (`conversations` table) via `GET/DELETE /api/conversations`, `POST /api/conversations/sync`, and `PUT/DELETE /api/conversations/{id}` with `localStorage` offline cache migration and Data Management clear control. |
| **Personal Memory System** | Persistent Memory & Retrieval | **Implemented & Tested** | SQLite `memories` table with sensitive-credential blocking, pinned + keyword-ranked context retrieval injected across Gemini/Groq/OpenRouter system prompts, `/remember <fact>` chat command, 1-click Save-to-Memory message actions, and Settings **Personal Memory** CRUD/export UI. |
| **Voice Assistant (STT + TTS)** | Multilingual Speech I/O | **Implemented & Tested** | English (`en-IN`/`en-US`), Hindi (`hi-IN`), and Marathi (`mr-IN`) voice dictation/search plus interruptible Markdown-cleaned Text-to-Speech **Listen / Stop** read-aloud on assistant messages. |
| **Developer Project Workspace** | Sandboxed Code & Diff Assistant | **Implemented & Tested** | Collapsible workspace drawer (`Developer Workspace`), authorized local project registration + starter templates (`empty`, `python-fastapi`, `web-app`), traversal/secret-blocked file explorer, pinned file AI prompt context injection, chat code-proposal extractor (`Apply N file(s)`), unified diff preview modal with automatic `.bhaiai-backups` snapshots, and `.zip` archive download. |
| **KRUTIX Tech Account SSO** | Exclusive Account Auth | **Implemented & Tested** | Guest chat access + Sidebar **Sign in / Register** modal exclusively via **KRUTIX Tech** (`GET /sso/authorize` + server-to-server `POST /api/v1/sso/exchange`), encrypted `KRUTIX_CLIENT_SECRET` support (`backend/.env` or DPAPI vault), hashed SQLite `user_sessions` with `HttpOnly` cookie, and `/auth/krutix/callback` SPA handling. |

---

## Verification Summary

- **Backend (`pytest -v`):** Loopback HTTP integration tests covering health, SQLite settings persistence/migration, concurrent reads, Windows/Linux encrypted vault & secret redaction, Gemini + Groq + OpenRouter discovery/verify/streaming/fallback/paid-model guard/cancellation/token tracking, file uploads, Image Studio, CORS origins, SPA serving, and optional access-token protection.
- **Frontend (`npm run lint`, `npm test`, `npm run build`):** Covers unconfigured multi-provider setup state, Gemini + Groq + OpenRouter mid-conversation model switching, streaming chat + branching, file/image uploads & voice input, Image Studio, and clarity styles.
