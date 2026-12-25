# TutorAI — Socratic Programming Tutor

A full-stack AI programming tutor with a dynamic Socratic teaching engine, interactive code editor, and local code execution sandbox. Available as both a web app and a standalone Electron desktop app (macOS & Windows).

## Architecture

```
frontend/   Next.js 14 app — 3-pane UI (Sidebar, Chat, Editor/Test)
backend/    Node.js/Express — Orchestrator, Sandbox, Observer, Session
electron/   Electron desktop wrapper (bundles backend + static frontend)
build/      App icons (.icns, .ico, .png, .svg)
scripts/    Cross-platform setup and asset helpers
```

## Prerequisites

- **Node.js 20+**
- **LLM provider** — either:
  - [LM Studio](https://lmstudio.ai) running locally on port `1234` (load any instruction-tuned model such as Llama 3, Qwen, or Mistral), **or**
  - An [OpenRouter](https://openrouter.ai) (or custom OpenAI-compatible) API key configured in the in-app **Settings** modal
- **Optional sandbox runtimes** (JavaScript/TypeScript run natively via `node:vm`):
  - **Python 3.11+** (`python3`) for Python exercises
  - **Java JDK** (`java`/`javac`) for Java exercises
  - **R** (`Rscript`) for R exercises

## Quick Start

```bash
git clone https://github.com/ErishMan/TutorAI.git
cd TutorAI
npm run setup
```

`npm run setup` checks your Node/runtime versions, creates `backend/.env` and `frontend/.env.local` from `.env.example`, installs all workspace dependencies, and prepares the offline Monaco Editor assets.

### Run in Development Mode (Web)

```bash
npm run dev
```

- Frontend: `http://localhost:3000`
- Backend: `http://localhost:3001`

### Run as Desktop App (Electron)

```bash
npm run build
npm run start:app
```

### Package Desktop Installers

```bash
npm run package:mac   # Builds release/TutorAI-1.0.0-arm64.dmg & mac-arm64/TutorAI.app
npm run package:win   # Builds release/TutorAI Setup 1.0.0.exe & portable .exe
```

### Typecheck & Tests

```bash
npm run typecheck
npm test
```

## Key Files

| File | Purpose |
|---|---|
| `backend/src/prompts/tutor-system-prompt.md` | Full Sage persona + pedagogical decision logic |
| `backend/src/services/TutorOrchestrator.ts` | Core Socratic tutoring loop |
| `backend/src/services/ExecutionObserver.ts` | Code execution → pedagogical observation |
| `backend/src/services/SandboxExecutor.ts` | Code runner (`node:vm` for JS/TS, stripped-env subprocesses for Python/Java/R) |
| `frontend/src/hooks/useTutorSession.ts` | Session state + API integration |
| `frontend/src/app/page.tsx` | 3-pane layout root |
| `electron/src/main.ts` | Electron main process & in-process backend launcher |

## Tutor Modes

| Mode | When | Hints |
|---|---|---|
| `chat` | Confusion, rapport, concepts | Always |
| `sandbox` | Practice, experimentation | On request |
| `test` | Mastery assessment | Never |

## Environment Variables

Created automatically by `npm run setup` from `backend/.env.example` and `frontend/.env.example`:

- **`backend/.env`**: `PORT=3001`, `CORS_ORIGIN=http://localhost:3000`, `LM_STUDIO_BASE_URL=http://127.0.0.1:1234/v1`, `LM_STUDIO_MODEL=local-model`, `LM_STUDIO_MAX_TOKENS=10000`, `MAX_SANDBOX_EXECUTION_MS=5000`, `ENABLE_CODE_EXECUTION=true`
- **`frontend/.env.local`**: `NEXT_PUBLIC_API_URL=http://localhost:3001`
- In-app LLM provider overrides (e.g. OpenRouter API key) are saved in `~/.tutorai/config.json` (or the Electron `userData` directory when packaged).
