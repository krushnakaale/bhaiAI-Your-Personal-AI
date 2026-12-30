<div align="center">

<img src="frontend/public/bhaiai-logo.svg" alt="bhaiAI Logo" width="72" height="72" />

# bhaiAI

### Your Personal AI. Your Development Partner.

**A fast, personal cloud AI assistant featuring multi-provider streaming chat (Google Gemini, Groq, OpenRouter), AI Image Studio, voice & multimodal uploads, encrypted credential storage, and cloud deployment support.**

[![Version](https://img.shields.io/badge/Version-v0.1.0-06B6D4?style=for-the-badge)](https://github.com/krushnakaale/bhaiAI-Your-Personal-AI)
[![React](https://img.shields.io/badge/React-19-149ECA?style=for-the-badge&logo=react&logoColor=white)](https://react.dev/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python_3.12-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Providers](https://img.shields.io/badge/Cloud_AI-Gemini_·_Groq_·_OpenRouter-4285F4?style=for-the-badge)](https://ai.google.dev/)
[![MIT](https://img.shields.io/badge/License-MIT-22C55E?style=for-the-badge)](LICENSE)

**Built by Krushna Kale**

</div>

---

## Overview

**bhaiAI** is a personal AI web application powered by a React + TypeScript frontend and a Python FastAPI backend bound to `127.0.0.1`. It connects securely to cloud AI models using encrypted per-user credentials stored locally on your machine, streams responses in real time over Server-Sent Events (SSE), tracks token usage in SQLite, and provides a clean, responsive workspace across desktop and mobile viewports.

---

## Screenshots

### Desktop Streaming Chat & Syntax Highlighting
![bhaiAI Desktop Streaming Chat](docs/screenshots/desktop-chat.png)

### Cloud AI Provider Setup, Quota Controls & Token Tracking
![bhaiAI AI Models Settings](docs/screenshots/settings-ai-models.png)

### Responsive Mobile View (`390×844`)
![bhaiAI Mobile View](docs/screenshots/mobile-chat.png)

---

## Key Features

### Cloud AI Chat & Multi-Provider Streaming
- **Multi-Provider Cloud AI:** Unified support for **Google Gemini API**, **Groq API**, and **OpenRouter API** with live dynamic model discovery and seamless mid-conversation provider switching.
- **Live Web Search Grounding:** Toggle the composer **Search** pill (`Google Search`) to ground answers in live web results with searched queries and clickable verified source citations (plus automatic Gemini routing when enabled).
- **Multimodal Uploads & Voice I/O:** Attach images, PDFs, code/text files, or audio clips (`+` menu, drag-and-drop, or `Ctrl+V` paste), dictate prompts in English/Hindi/Marathi, and listen to answers with interruptible **Read-Aloud (TTS)** controls.
- **Personal Memory System:** Persistent SQLite memory store with credential-blocking safeguards, relevance-ranked prompt injection across Gemini, Groq, and OpenRouter, `/remember` chat commands, 1-click Save-to-Memory message buttons, and a full **Settings → Personal Memory** manager (pin, edit, filter, export, delete).
- **Authorized Project Workspace:** Collapsible **Developer Workspace** panel supporting project creation (with `python-fastapi` / `web-app` starter templates) or opening local folders, strict path/secret isolation, file pinning into AI prompt context, unified diff preview & automatic backups before applying chat-generated code changes, and `.zip` source archive export.
- **AI Image Studio:** Natural language prompt detection + dedicated `Create image` mode supporting realistic/cinematic/portrait/art/3D/logo presets, HD resolution, and regenerable/tweakable prompts.
- **Real-Time SSE Streaming:** Token-by-token streaming output with answer clarity modes (`Balanced`, `Direct`, `Step-by-Step`, `Technical`), **Stop** control, and inline retry recovery.
- **Conversation Branching:** Edit any message and resend, or regenerate responses to switch cleanly between alternate response branches (`< 1/2 >`).
- **Rate-Limit & Free-Tier Protection:** Automatically prioritizes free-tier models, supports rate-limit (`429`) fallback across free models, and locks paid/credit models unless explicitly approved.

### Rich Conversation Experience
- **Markdown & Code Rendering:** Full GitHub-Flavored Markdown, syntax-highlighted code blocks (`highlight.js`) with one-click copy, tables, SVG charts, and KaTeX mathematical equations.
- **Conversation Management & SQLite Sync:** New chat, persistent per-chat URLs (`/c/<id>`) that reconnect cleanly on browser refresh, backend SQLite conversation tree persistence with automatic `localStorage` migration, search across active and archived chats (`Ctrl+K`), pin, rename, archive, delete, temporary chat mode, bulk clear in Data Management, and export to `.md` or `.json`.
- **Personalization & Custom Instructions:** Persistent user profile, tone preferences, and custom instructions injected into the system prompt.

### Themes & Customization
- **Dark, Light & System Modes:** Instant theme switching with zero horizontal overflow across desktop and mobile screens.
- **7 Ambient Color Atmospheres:** `Charcoal`, `Celestial`, `Violet`, `Crimson`, `Emerald`, `Gold`, and `Rose`, plus toggles for ambient glow, hairline grid, font sizing, and reduced motion.

---

## Security & Privacy

- **Cross-Platform Encrypted Credential Vault:** API keys are stored encrypted via **Windows DPAPI** (`credentials.dpapi.json`) locally on Windows, or an HMAC-authenticated encrypted vault (`credentials.local.json`) on Linux/cloud hosts — plus optional read-only environment variable fallbacks.
- **KRUTIX Tech Exclusive SSO Login & Register:** Guest access is available immediately (automatically prompting sign-in after 2.5 minutes if logged out), with Sidebar **Sign in** and **Register** actions powered exclusively by **KRUTIX Tech** (`https://krutix-tech.vercel.app`) via one-time SSO code handoff (`GET /sso/authorize` + `POST /api/v1/sso/exchange`) and hashed `HttpOnly` SQLite sessions. New users create their KRUTIX Tech account first and return signed into bhaiAI automatically.
- **Zero Frontend Exposure:** Credentials never enter frontend state, `localStorage`, or logs, and secret substrings (`AIza...`, `gsk_...`, `sk-or-v1-...`, `pk_...`) are redacted from error traces.
- **Optional Public Access Gate:** Set `BHAIAI_ACCESS_TOKEN` on hosted instances to require an `X-BhaiAI-Token` header on API requests.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite 6, Tailwind CSS v4, Zustand, Lucide Icons, `react-markdown`, KaTeX, `highlight.js` |
| **Backend** | Python 3.12, FastAPI, Pydantic v2, SQLAlchemy, SQLite, `httpx`, Uvicorn, `psutil` |
| **Security** | Windows DPAPI (`CryptProtectData` / `CryptUnprotectData`), secret redaction |
| **Testing** | Pytest, Vitest, Testing Library, ESLint, Playwright |

---

## Architecture & Project Structure

```mermaid
flowchart LR
  UI["React + TypeScript UI (Vite / Vercel)"] <-->|"REST + SSE (/api)"| API["FastAPI Backend (Local / Render / Docker)"]
  API --> Sec["Encrypted Credential Vault"]
  API --> DB[("SQLite (Settings & Token Usage)")]
  API <-->|"HTTPS SSE"| Providers["Google Gemini · Groq · OpenRouter"]
  API <-->|"Image Gen"| Studio["Image Studio (Nano Banana / Pollinations)"]
```

```text
bhaiAI/
├── Start-bhaiAI.bat              # One-click Windows setup & browser launcher
├── README.md
├── LICENSE
├── backend/
│   ├── requirements.txt
│   ├── app/
│   │   ├── main.py               # FastAPI app factory & lifespan setup
│   │   ├── config.py             # App metadata & data directory resolution
│   │   ├── api/routes.py         # REST + SSE chat endpoints
│   │   ├── db/__init__.py        # SQLAlchemy ORM models (settings, usage_logs)
│   │   ├── schemas/              # Pydantic settings, provider, and chat schemas
│   │   ├── security/             # Windows DPAPI credential store & redaction
│   │   └── services/             # Gemini discovery/streaming & settings repo
│   └── tests/                    # Pytest unit & HTTP integration suite
├── frontend/
│   ├── package.json
│   ├── public/bhaiai-logo.svg
│   └── src/
│       ├── components/           # Chat, composer, layout, and modal components
│       ├── services/api.ts       # Typed REST + SSE client
│       ├── state/                # Zustand chat & settings stores
│       └── styles/               # Design tokens & global stylesheets
├── e2e/verify_gemini_cloud.mjs   # End-to-end Playwright verification suite
└── docs/
    ├── ARCHITECTURE.md
    ├── SECURITY.md
    └── screenshots/
```

---

## Getting Started

### Prerequisites
- **Windows 10 / 11 (64-bit)**
- **Python 3.12+**
- **Node.js 20+**
- A **Google Gemini API key** from [Google AI Studio](https://aistudio.google.com/)

### Option 1: One-Click Launch (Recommended)

Double-click **`Start-bhaiAI.bat`** in the project root (or run `.\Start-bhaiAI.bat`). It automatically:
1. Creates `backend\.venv` and installs `backend\requirements.txt` if needed.
2. Installs `frontend\node_modules` if needed.
3. Starts the FastAPI backend (`127.0.0.1:8000`) and Vite frontend (`127.0.0.1:5173`) silently in the background (no extra terminal windows; run **`Stop-bhaiAI.bat`** or `Start-bhaiAI.bat --stop` to shut them down).
4. Opens **`http://127.0.0.1:5173/`** directly in your default browser.

### Option 2: Manual Startup

```powershell
# Terminal 1 — Backend
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000

# Terminal 2 — Frontend
cd frontend
npm install
npm run dev
```

### First-Time Setup in the App
1. Open **`http://127.0.0.1:5173/`**.
2. Click **Configure AI Key** (or **Settings -> AI Models**).
3. Add and click **Verify & Save** for **Google Gemini**, **Groq API** (`gsk_...`), and/or **OpenRouter API** (`sk-or-v1-...`).
4. Select any ready model in the header or composer and start chatting.

---

## Cloud Deployment (Vercel + Render / Docker)

bhaiAI supports split cloud hosting (**Vercel** for the React frontend + **Render** / Docker for the FastAPI backend) as well as single-container Docker hosting:

1. **Deploy Backend on Render:** Connect this repository and deploy using [`render.yaml`](./render.yaml) (root directory `backend`, start command `uvicorn app.main:create_app --factory --host 0.0.0.0 --port $PORT`, health check `/api/health`). Set `BHAIAI_CORS_ORIGINS` to your Vercel URL and optionally configure `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, or `BHAIAI_ACCESS_TOKEN`.
2. **Deploy Frontend on Vercel:** Import this repo with root directory `frontend` (uses [`frontend/vercel.json`](./frontend/vercel.json)) and set `VITE_API_BASE` to your live Render backend URL (`https://your-service.onrender.com`).
3. **Single Docker Container:** Build and run [`backend/Dockerfile`](./backend/Dockerfile) with `PORT=8000` (see [`backend/.env.example`](./backend/.env.example)).

---

## API Endpoints

| Method & Path | Description |
| --- | --- |
| `GET /api/health` | Backend status, runtime info, and active data directory |
| `GET /api/settings` · `PATCH /api/settings` | Load or partially update persisted settings |
| `POST /api/settings/reset` · `GET /api/settings/export` | Reset or download settings as JSON |
| `GET /api/providers/status` | Live connectivity & model discovery across Gemini, Groq, and OpenRouter |
| `POST /api/providers/{provider}/verify` | Verify a `gemini`, `groq`, or `openrouter` key live and save it securely |
| `POST /api/providers/{provider}/test` | Test connectivity using the stored encrypted key |
| `DELETE /api/providers/{provider}/key` | Delete the stored provider API key |
| `POST /api/chat/stream` | Stream real-time SSE chat tokens with conversation context |
| `POST /api/chat/cancel/{request_id}` | Cancel an active streaming response |
| `GET /api/usage` · `POST /api/usage/reset` | Inspect or reset persisted SQLite token usage counters |
| `GET /api/conversations` · `POST /api/conversations/sync` | List persisted SQLite conversations or migrate local browser history |
| `PUT /api/conversations/{id}` · `DELETE /api/conversations/{id}` | Save, update, or delete a persisted conversation tree |
| `DELETE /api/conversations` | Clear all persisted SQLite conversations |
| `GET /api/memories` · `POST /api/memories` | List, search, or save guarded Personal Memory entries |
| `PATCH /api/memories/{id}` · `DELETE /api/memories/{id}` | Edit, pin, or delete a memory entry |
| `GET /api/memories/export` · `DELETE /api/memories` | Export stored memories as JSON or clear all |
| `GET /api/projects` · `POST /api/projects` | List, create, or authorize a local project workspace |
| `GET /api/projects/{id}/tree` · `GET .../file` | Browse authorized workspace tree or read source files |
| `POST /api/projects/{id}/preview` · `POST .../apply` | Preview unified diffs and apply approved edits with automatic backups |
| `GET /api/projects/{id}/archive` | Download project workspace source files as `.zip` |
| `GET /api/auth/session` · `GET /api/auth/krutix/url` | Inspect active KRUTIX Tech user session or build SSO authorize URL |
| `POST /api/auth/krutix/callback` · `POST /api/auth/logout` | Exchange one-time KRUTIX SSO code for an `HttpOnly` session or sign out |

---

## Testing & Verification

```powershell
# Backend integration & API tests (Pytest)
cd backend
.\.venv\Scripts\python.exe -m pytest -v

# Frontend lint, unit tests, and production build
cd frontend
npm run lint
npm test
npm run build
```

---

## Roadmap

- **Integrated Terminal & Live Preview:** Sandboxed command runner and live app preview pane inside Project Workspace.
- **Desktop Packaging:** Native Windows installer packaging via Tauri.

---

## License

Distributed under the **MIT License**. See [LICENSE](./LICENSE) for details.

---

## As a Developer

**Krushna Kale — Software Developer & Full-Stack Builder**

Passionate about building practical AI tools, responsive web applications, Python automation backends, and clean developer experiences.

**Focus Areas:** `React` · `TypeScript` · `Python` · `FastAPI` · `Full-Stack Development` · `AI Integration`

<div align="center">

### Connect With Me

[![Portfolio](https://img.shields.io/badge/Portfolio-222222?style=for-the-badge&logo=vercel&logoColor=white)](https://krushnakaale.vercel.app/)
[![GitHub](https://img.shields.io/badge/GitHub-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/krushnakaale)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white)](https://linkedin.com/in/krushnakaale)
[![Instagram](https://img.shields.io/badge/Instagram-E4405F?style=for-the-badge&logo=instagram&logoColor=white)](https://instagram.com/krushnakaale/)
[![Gmail](https://img.shields.io/badge/Email-EA4335?style=for-the-badge&logo=gmail&logoColor=white)](mailto:krushnakaale@gmail.com)

</div>
