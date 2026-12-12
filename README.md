# Lectura: Academic Planner, Slide Quizzes & Reminders

React 19 + Vite + Tailwind v4 frontend, Express + Gemini backend (TypeScript).

## Run in VS Code

1. Install **Node.js 20 or newer** (https://nodejs.org). Check with `node -v`.
2. Open this folder in VS Code (`File > Open Folder…`) and open a terminal (`Ctrl+\``).
3. Create your environment file:
   - macOS / Linux: `cp .env.example .env`
   - Windows (PowerShell): `copy .env.example .env`
4. Edit `.env` and set `GEMINI_API_KEY` (free key: https://aistudio.google.com/apikey).
   Optionally set `ADMIN_EMAIL` / `ADMIN_PHONE` (shown on the Feedback page).
5. Install and start:
   ```bash
   npm install
   npm run dev
   ```
6. Open http://localhost:3000

The app works without a Gemini key; only the AI features (slide quizzes, timetable and event import) are disabled.

## Production

```bash
npm run build   # builds dist/ (frontend) and dist-server/ (server)
npm start       # serves everything on $PORT (default 3000)
```

Or use the included `Dockerfile` (Cloud Run, Render, Railway, Fly…). Set `GEMINI_API_KEY` as a secret on the host.
Mount a persistent volume at `DATA_DIR` (default `./data`), otherwise saved data is lost on restart.

## Project layout

```
server/          Express API (index, store, ai, pptx, security)
src/             React app
  components/    Views and shared UI
  data/          Seed (sample) data + default settings
  utils/         calendar (.ics), http, ids, sound, file reader
```

## Security notes

- Each browser gets its own anonymous workspace id, so users cannot read or overwrite each other's data.
- AI endpoints are rate limited, validate file types and size, and never expose internal errors.
- `GEMINI_API_KEY` stays on the server. It is never sent to the browser.
- The old `/api/download-source` endpoint was removed (it could leak `.env` and user data).
- For real multi-user deployments add proper accounts (e.g. Firebase Auth / Auth.js) before going public.
