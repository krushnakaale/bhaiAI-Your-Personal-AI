# bhaiAI v0.1.0

**Tagline:** *Your Personal AI. Your Development Partner.*  
**Developer:** Krushna Kale  
**Architecture:** Cloud AI Architecture (Google Gemini primary; Groq & OpenRouter planned sequentially after Gemini verification)

## Current Active Scope

- **ChatGPT-Style UI + Original DIA Theme:** Extracted read-only from `D:\Dia-source-1.5.2` into [dia-tokens.css](frontend/src/styles/dia-tokens.css) (DIA Dark, adapted DIA Light, 7 DIA atmospheres, bundled offline Fontsource fonts).
- **Cloud AI Integration (Google Gemini):**
  - Dynamic model discovery via `/v1beta/models` (prefers eligible free-tier models; requires approval for paid models).
  - Encrypted API credential storage via Windows DPAPI (`CryptProtectData`).
  - Live SSE streaming, Stop generation, Regenerate, Edit & Resend branching, rate-limit `429` free-tier fallback, timeouts, and SQLite token usage tracking.

## Running Locally

```powershell
# Terminal 1 (Backend)
cd e:\bhaiAI\backend
.\.venv\Scripts\python.exe -m uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000

# Terminal 2 (Frontend)
cd e:\bhaiAI\frontend
npm run dev
```

Open `http://127.0.0.1:5173/`, open **Settings -> AI Models**, and paste your Google Gemini API key to verify and start chatting.
