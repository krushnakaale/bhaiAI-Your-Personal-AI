# bhaiAI — Functional Status (Single Source of Truth)

**Last Updated:** 2026-12-24  
**Current Active Milestone:** **Multi-Provider Cloud AI (Gemini · Groq · OpenRouter) + Cloud Deployment Readiness**  
**Architecture Constraint:** Cloud-based AI only (Ollama & local model downloads removed).

---

## Provider & Studio Integration Status

| Provider / Module | Role | Status | Details |
|---|---|---|---|
| **Google Gemini API** | Primary Multimodal Cloud AI | **Implemented & Tested** | Dynamic model discovery (`/v1beta/models`), encrypted key storage, live verify & `Test Connection`, fast SSE streaming, multimodal image/PDF/audio/text attachments, `429`/retired free-tier fallback, paid-model guard, Stop, Regenerate, Edit & Resend, SQLite token usage. |
| **Groq API** | Fast Cloud Inference | **Implemented & Tested** | Dynamic `/models` discovery, `gsk_...` credential verification/test/remove, SSE streaming via unified OpenAI-compatible adapter, multimodal image URLs + text attachments, `429` fallback, Stop & SQLite token tracking. |
| **OpenRouter API** | Multi-Model Cloud Router | **Implemented & Tested** | Dynamic `/models` discovery with free-tier (`:free` / zero-cost pricing) detection, paid-model approval guard, SSE streaming, `429` fallback, Stop & SQLite token tracking. |
| **Image Studio** | Visual Generation | **Implemented & Tested** | Natural image intent detection + `Create image` mode, Gemini Prompt Director (multi-language enhancement), Nano Banana + Pollinations Studio / Free Classic fallback, aspect ratio & HD controls, gallery preview, Regenerate & Tweak. |
| **Deployment & Cross-Platform Vault** | Cloud Hosting Support | **Implemented & Tested** | Windows DPAPI + Linux HMAC-encrypted credential vault (`credentials.local.json`), env fallbacks (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`), configurable `BHAIAI_CORS_ORIGINS`, `VITE_API_BASE` origin resolver, optional `BHAIAI_ACCESS_TOKEN`, SPA static serving, `render.yaml`, `backend/Dockerfile`, and `frontend/vercel.json`. |

---

## Verification Summary

- **Backend (`pytest -v`):** Loopback HTTP integration tests covering health, SQLite settings persistence/migration, concurrent reads, Windows/Linux encrypted vault & secret redaction, Gemini + Groq + OpenRouter discovery/verify/streaming/fallback/paid-model guard/cancellation/token tracking, file uploads, Image Studio, CORS origins, SPA serving, and optional access-token protection.
- **Frontend (`npm run lint`, `npm test`, `npm run build`):** Covers unconfigured multi-provider setup state, Gemini + Groq + OpenRouter mid-conversation model switching, streaming chat + branching, file/image uploads & voice input, Image Studio, and clarity styles.
