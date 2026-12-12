# Lectura — Academic Planner, Slide Quizzes & Reminders

Full-stack TypeScript web app (`React 19` + `Vite` + `Tailwind CSS v4` + `Express` + `@google/genai`).

## Open & Run in VS Code

1. Open this extracted folder in **VS Code** (`File -> Open Folder...`).
2. Open the integrated terminal (`Ctrl+\`` / `Cmd+\``) and install dependencies:
   ```bash
   npm install
   ```
3. Create your local environment file from `.env.example`:
   ```bash
   cp .env.example .env
   ```
   Then set `GEMINI_API_KEY` inside `.env` (used server-side in `server.ts` for timetable image/PDF extraction, slide/video/PowerPoint quiz generation, and event imports).
4. Start the development server on port `3000`:
   ```bash
   npm run dev
   ```
5. Open `http://localhost:3000` in your browser.

## Useful Scripts

- `npm run dev` — Starts Express + Vite middleware on port `3000`
- `npm run build` — Builds the production client bundle into `dist/`
- `npm run lint` — Runs TypeScript type checking (`tsc --noEmit`)
- `npm start` — Runs the production Express server (`node server.ts`)
