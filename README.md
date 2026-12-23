<div align="center">

<img src="frontend/public/bhaiai-logo.svg" alt="bhaiAI Logo" width="72" height="72" />

# bhaiAI

### Your Personal AI. Your Development Partner.

**A fast, local-first cloud AI assistant featuring real-time streaming chat, dynamic model discovery, conversation branching, encrypted credential storage, and customizable dark/light themes.**

[![Version](https://img.shields.io/badge/Version-v0.1.0-06B6D4?style=for-the-badge)](https://github.com/krushnakaale/bhaiAI-Your-Personal-AI)
[![React](https://img.shields.io/badge/React-19-149ECA?style=for-the-badge&logo=react&logoColor=white)](https://react.dev/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python_3.12-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Gemini](https://img.shields.io/badge/Cloud_AI-Google_Gemini-4285F4?style=for-the-badge&logo=googlegemini&logoColor=white)](https://ai.google.dev/)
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

### Cloud AI Chat & Streaming
- **Google Gemini Integration:** Live dynamic model discovery via `/v1beta/models` (no hardcoded model lists).
- **Real-Time SSE Streaming:** Token-by-token streaming output with live generation indicators.
- **Conversation Branching:** Edit any message and resend, or regenerate responses to switch cleanly between alternate response branches (`< 1/2 >`).
- **Stream Control & Recovery:** Instant request cancellation (**Stop**), configurable request timeouts, and inline retry controls on connection errors.
- **Rate-Limit & Free-Tier Protection:** Automatically prioritizes eligible free-tier models, supports optional rate-limit (`429`) fallback across free-tier models, and locks non-free-tier models unless explicitly enabled.

### Rich Conversation Experience
- **Markdown & Code Rendering:** Full GitHub-Flavored Markdown, syntax-highlighted code blocks (`highlight.js`) with one-click copy, tables, SVG charts, and KaTeX mathematical equations.
- **Conversation Management:** New chat, search across active and archived chats (`Ctrl+K`), pin, rename, archive, delete, temporary (unpersisted) chat mode, and export to `.md` or `.json`.
- **Personalization & Custom Instructions:** Persistent user profile, tone preferences, and custom instructions injected into the system prompt.

### Themes & Customization
- **Dark, Light & System Modes:** Instant theme switching with zero horizontal overflow across desktop and mobile screens.
- **7 Ambient Color Atmospheres:** `Charcoal`, `Celestial`, `Violet`, `Crimson`, `Emerald`, `Gold`, and `Rose`, plus toggles for ambient glow, hairline grid, font sizing, and reduced motion.

---

## Security & Privacy

- **Encrypted API Key Storage:** API keys are stored encrypted per Windows user via **Windows DPAPI** (`CryptProtectData`) inside `%APPDATA%\bhaiAI\credentials.dpapi.json`.
- **Zero Frontend Exposure:** Credentials never enter frontend state, `localStorage`, or logs, and secret substrings are redacted from error traces.
- **Localhost Isolation:** The FastAPI backend binds strictly to `127.0.0.1` and persists non-secret preferences and token usage logs in local SQLite (`bhaiai.db`).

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
  UI["React + TypeScript UI (127.0.0.1:5173)"] <-->|"REST + SSE (/api)"| API["FastAPI Backend (127.0.0.1:8000)"]
  API --> Sec["DPAPI Credential Vault"]
  API --> DB[("SQLite (Settings & Token Usage)")]
  API <-->|"HTTPS SSE Stream"| Gemini["Google Gemini API"]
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
3. Starts the FastAPI backend (`127.0.0.1:8000`) and Vite frontend (`127.0.0.1:5173`).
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
2. Click **Configure Gemini Key** (or **Settings -> AI Models**).
3. Paste your Google Gemini API key and click **Verify & Save**.
4. Select an available Gemini model and start chatting.

---

## API Endpoints

| Method & Path | Description |
| --- | --- |
| `GET /api/health` | Backend status, runtime info, and active data directory |
| `GET /api/settings` · `PATCH /api/settings` | Load or partially update persisted settings |
| `POST /api/settings/reset` · `GET /api/settings/export` | Reset or download settings as JSON |
| `GET /api/providers/status` | Live Gemini connectivity & dynamic model discovery |
| `POST /api/providers/gemini/verify` | Verify a key live and save it via DPAPI |
| `POST /api/providers/gemini/test` | Test connectivity using the stored encrypted key |
| `DELETE /api/providers/gemini/key` | Delete the stored Gemini API key |
| `POST /api/chat/stream` | Stream real-time SSE chat tokens with conversation context |
| `POST /api/chat/cancel/{request_id}` | Cancel an active streaming response |
| `GET /api/usage` · `POST /api/usage/reset` | Inspect or reset persisted SQLite token usage counters |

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

- **Secondary Cloud Providers:** Groq API and OpenRouter API integration following live Gemini verification.
- **Backend Conversation Sync:** SQLite persistence for full conversation trees and search.
- **Project Assistant & Tools:** Authorized workspace inspection, code planning, and diff-based approvals.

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
