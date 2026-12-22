# bhaiAI Architecture (v0.1.0)

**Developer:** Krushna Kale  
**Formula:** ChatGPT-style UI + Original DIA Theme + Intelligent Coding Agents + Personal Memory + Secure System Automation = bhaiAI

## System Overview

bhaiAI is built as a local-first web and desktop application with a React/TypeScript frontend and a Python 3.12 FastAPI backend bound to `127.0.0.1`.

### 1. Frontend (`frontend/`)
- **Stack:** React, TypeScript, Vite, Tailwind CSS v4, Zustand, Lucide Icons, Motion (`motion/react`), KaTeX, Shiki/Highlight-ready Markdown renderer.
- **Design System (`src/styles/dia-tokens.css`):** Extracted from `D:\Dia-source-1.5.2` (read-only) with DIA Dark as primary, a faithful DIA Light adaptation, and all 7 DIA atmosphere accents (`charcoal`, `celestial`, `violet`, `crimson`, `emerald`, `gold`, `rose`).
- **Layout:** Clean ChatGPT-style shell: collapsible left rail, top navigation bar, centered `"What can I help you build today?"` welcome screen, expandable composer, branching conversation view, and collapsible/on-demand modals & workspace drawer.
- **Performance:** Heavy developer modules (Monaco Editor and `xterm.js` in Phases 05–06) are isolated for lazy loading so standard chat stays fast and uncluttered.

### 2. Backend (`backend/`)
- **Stack:** Python 3.12.10, FastAPI, Pydantic v2, SQLAlchemy + SQLite (`aiosqlite` / stdlib `sqlite3`), Uvicorn.
- **Storage Paths:** Runtime data and settings are stored under `%APPDATA%\bhaiAI` (overridable via `BHAIAI_DATA_DIR` for isolated testing).
- **Phase 01–02 Endpoints:**
  - `GET /api/health` — Backend liveness, version (`0.1.0`), Python/SQLite runtime info, and hardware/disk telemetry.
  - `GET /api/settings` & `PATCH /api/settings` — Persistent user configuration covering all 16 settings categories (General, Appearance, AI Models, Personalization, Custom Instructions, Memory, Voice, Language, Developer Tools, GitHub, Automation, Permissions, Privacy & Security, Data Management, Usage Statistics, About).
  - `POST /api/settings/reset` & `GET /api/settings/export` — Reset and JSON export of non-secret preferences.
  - `GET /api/models/catalog` — Configured provider & model capability catalog (honest unconfigured/offline status until Phase 03).

### 3. Planned Later-Phase Extensions
- **Phase 03:** Unified AI provider adapters (Ollama, Gemini, OpenAI, Anthropic, DeepSeek, Custom OpenAI-compatible) + SSE token streaming + keyring secrets.
- **Phase 04:** SQLite conversation tree persistence + personal memory + ChromaDB/FTS5 semantic retrieval.
- **Phase 05–06:** Project workspaces, Monaco Editor, `xterm.js` PTY terminal, snapshots/rollback.
- **Phase 07–11:** LangGraph multi-agent orchestration, GitHub integration, research & document generation (PDF/DOCX/XLSX/PPTX), multilingual voice (EN/HI/MR), restricted system automation.
- **Phase 12–13:** Security audit, optimization, Tauri desktop packaging (`v0.1.0`).
