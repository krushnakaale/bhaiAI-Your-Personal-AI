# bhaiAI v0.1.0

**Tagline:** *Your Personal AI. Your Development Partner.*  
**Developer:** Krushna Kale

## Current Scope (Phases 01–02)

- **DIA Theme Extraction:** Extracted from `D:\Dia-source-1.5.2` (read-only) into [dia-tokens.css](frontend/src/styles/dia-tokens.css), including DIA Dark, adapted DIA Light, and all 7 atmosphere accents (`charcoal`, `celestial`, `violet`, `crimson`, `emerald`, `gold`, `rose`).
- **ChatGPT-Style UI:** Collapsible sidebar (`New Chat`, `Search Chats`, `Library`, `Projects`, `AI Agents`, `Developer Workspace`, `Pinned`, `Recent`, `Profile`, `Settings`), top navigation bar, centered `"What can I help you build today?"` welcome screen, expandable multiline composer with drag-drop attachments/context/modes, conversation branching, markdown/KaTeX/highlight/table/SVG chart rendering, and 16-section persistent Settings.
- **FastAPI Backend:** Python 3.12.10 + FastAPI + SQLAlchemy SQLite persistence for settings, runtime health telemetry, and honest provider/model catalog metadata.

## Running Locally

### 1. Backend
```powershell
cd e:\bhaiAI\backend
.\.venv\Scripts\python.exe -m uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000 --reload
```

### 2. Frontend
```powershell
cd e:\bhaiAI\frontend
npm run dev
```

Or run both together via `scripts\start-dev.ps1`.
