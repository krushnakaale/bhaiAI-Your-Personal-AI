# bhaiAI Architecture (v0.1.0 — Cloud AI Architecture)

**Developer:** Krushna Kale  
**Primary Provider:** Google Gemini API (Secondary: Groq API, OpenRouter API after Gemini verification)

## System Overview

bhaiAI is a cloud-AI-powered personal assistant built with a React/TypeScript frontend and a Python 3.12 FastAPI backend bound to `127.0.0.1`.

### 1. Frontend (`frontend/`)
- **Stack:** React, TypeScript, Vite, Tailwind CSS v4, Zustand, Lucide Icons, KaTeX, Highlight.js, local Fontsource typography.
- **Design System (`src/styles/dia-tokens.css`):** Extracted read-only from `D:\Dia-source-1.5.2` (DIA Dark, adapted DIA Light, 7 DIA atmospheres).
- **Layout:** ChatGPT-style shell with collapsible left sidebar, top navigation bar, live model selector, centered welcome screen (`"What can I help you build today?"`), streaming Markdown/code renderer, Stop/Regenerate/Edit-and-Resend branching, and streamlined persistent Settings.

### 2. Backend (`backend/`)
- **Stack:** Python 3.12.10, FastAPI, Pydantic v2, SQLAlchemy + SQLite, httpx, Uvicorn.
- **Credentials (`app/security/credentials.py`):** Per-user Windows DPAPI (`CryptProtectData`) encrypted key store under `%APPDATA%\bhaiAI\credentials.dpapi.json`; keys are never sent to the frontend or printed in logs.
- **Cloud Providers (`app/services/providers.py`):**
  - **Google Gemini API:** Dynamic model discovery (`/v1beta/models`), free-tier prioritization, paid-model approval guard, SSE token streaming (`:streamGenerateContent?alt=sse`), rate-limit (`429`) free-tier fallback, request cancellation, timeouts, and SQLite token usage tracking (`usage_logs`).
  - **Groq API & OpenRouter API:** Planned secondary cloud providers once live Gemini chat is verified.
