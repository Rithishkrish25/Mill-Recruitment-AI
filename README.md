# Mill Recruitment AI

AI-assisted recruitment platform for textile mills and manufacturing hiring:
job listings and applications, a Tamil/English voice-guided interview flow,
structured evaluation rounds, and an HR pipeline dashboard — designed for
candidates who are more comfortable speaking Tamil than filling long English
forms.

> **Generic product.** Mill Recruitment AI is an independent product/demo by
> Rithish Krishna A. It is not built for, affiliated with, or endorsed by
> Rajapalayam Mills or any other specific company, and it carries no client
> branding, client data, or invented metrics. Sample/demo data is labelled
> "demo" wherever it appears.

## Features

- **Candidate experience** — browse jobs, apply, and complete interview
  rounds with questions read aloud in Tamil or English (voice + text answers).
- **Round 1 intake** — conversational collection of basic details with
  summary/edit/confirm before submission.
- **Round 2 technical interview** — domain question bank with rubric scoring;
  optional AI-provider evaluation, with an honest rubric/manual fallback when
  no AI key is configured (fallback scores are labelled, never passed off
  as AI).
- **HR pipeline** — candidates, stages, interviews, evaluations, dashboard
  statistics from the real database.
- **Role-based access** — `super_admin`, `hr_admin`, `hr_executive`,
  `department_manager`, `interviewer`, `candidate` (see
  `docs/SECURITY_AND_PRIVACY.md` for the matrix).
- **Tamil TTS micro-service** — Flask + Edge TTS (`tamil-tts/`), Tamil
  (`ta-IN-PallaviNeural`) and English (`en-IN-NeerjaNeural`) voices.
- **Optional notifications** — email via SMTP when configured; WhatsApp/SMS
  are an optional future extension (provider + budget required).

## Architecture

```text
frontend/    React + Vite + TypeScript SPA (deployed on Vercel)
backend/     Node + Express + TypeScript API, PostgreSQL (Render)
tamil-tts/   Python Flask + Edge TTS voice service (Render)
docs/        Audit, implementation checklist, security/privacy, API overview
render.yaml  Render Blueprint: backend + TTS + PostgreSQL
vercel.json  Vercel build/SPA-rewrite config for the frontend
```

The frontend talks to the backend via `VITE_API_URL` and to the TTS service
via `VITE_TTS_URL` (`POST /tts {"text","language":"ta"|"en"}` → audio,
`GET /health`). No host names are hard-coded in components. Backend API
detail lives in `backend/API.md`; cross-service contracts in
`docs/API_OVERVIEW.md`.

## Local development

Prerequisites: Node.js 20+, PostgreSQL 14+, Python 3.11+.

### 1. Database

```bash
createdb mill_recruitment
# or: psql -c "CREATE DATABASE mill_recruitment;"
```

### 2. Backend

```bash
cd backend
npm install
cp .env.example .env   # set DATABASE_URL, JWT_SECRET, CORS_ORIGIN
npm run migrate        # apply migrations (see backend/API.md if script names differ)
npm run seed           # seed roles/questions (+ demo data only if SEED_DEMO_DATA=true)
npm run dev            # API on http://localhost:5000
```

Demo accounts are created **only** by the seed step, from `SEED_ADMIN_EMAIL` /
`SEED_ADMIN_PASSWORD` (and related `SEED_*` vars) in your local `.env`. There
are no hard-coded/default production credentials; never enable demo seeding
on a real production database, and change seed passwords immediately anywhere
shared.

### 3. Tamil TTS

```bash
cd tamil-tts
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python app.py          # http://localhost:8000  (GET /health, POST /tts)
```

See `tamil-tts/README.md` for curl examples (Tamil + English) and config.

### 4. Frontend

```bash
cd frontend
npm install
cp .env.example .env   # VITE_API_URL, VITE_TTS_URL
npm run dev            # http://localhost:5173
```

## Environment variables

Full index with examples: root `.env.example`. Summary:

| Service | Variables |
|---|---|
| Frontend | `VITE_API_URL`, `VITE_TTS_URL` (browser-visible; no secrets) |
| Backend | `PORT`, `DATABASE_URL`, `CORS_ORIGIN`, `JWT_SECRET`, `JWT_EXPIRES`, `UPLOAD_DIR`, `MAX_UPLOAD_MB`, `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL`, `SMTP_HOST/PORT/USER/PASS/FROM`, `SEED_*` |
| TTS | `PORT`, `CORS_ORIGINS`, `TTS_VOICE_TA`, `TTS_VOICE_EN`, `MAX_TEXT_LENGTH`, `AUDIO_CACHE_DIR`, cache/rate-limit caps (`tamil-tts/.env.example`) |

Optional external credentials: an AI provider key (evaluation), SMTP
credentials (email). Both are off when blank. WhatsApp/SMS would need a
provider account and budget — not included, no spend assumed.

## Tests

```bash
cd backend && npm test     # backend test suite (see backend/API.md)
cd frontend && npm run build   # typecheck + production build
curl http://localhost:8000/health   # TTS smoke check
```

## Deployment

### Backend + TTS + PostgreSQL on Render

1. Push this repo to GitHub (owner step).
2. In Render: **New → Blueprint**, select the repo — `render.yaml` defines
   the Node API, the Python TTS service, and PostgreSQL, wiring
   `DATABASE_URL` from the database and generating `JWT_SECRET`.
3. Fill the `sync: false` variables in the dashboard: `CORS_ORIGIN` and
   `CORS_ORIGINS` = your Vercel frontend origin; AI/SMTP/`SEED_*` only if
   you use them.
4. Run migrations/seed against the Render database (Render shell or a
   one-off job), then check `GET /health` on both services.
5. Point the frontend env (below) at the two Render URLs and redeploy.

**Free-tier honesty:** free Render web services spin down when idle (slow
first request), the filesystem is ephemeral (uploads/TTS cache are lost on
restart — use object storage for real uploads), and free PostgreSQL is
time-limited and will expire. Fine for a demo; budget for paid instances +
managed Postgres/object storage before real candidate traffic. No deployment
account actions are performed by this repo's config alone.

### Frontend on Vercel

Option A (repo root, uses committed `vercel.json`): import the repo in
Vercel, keep the root directory as the repo root — the config installs/builds
inside `frontend/`, outputs `frontend/dist`, and rewrites all routes to
`index.html` for SPA routing.

Option B (root-directory alternative): set Vercel **Root Directory** to
`frontend`, framework preset Vite, build `npm run build`, output `dist`, and
add the same SPA rewrite (`/(.*)` → `/index.html`) in project settings or a
`frontend/vercel.json`. Use one option, not both.

Either way set `VITE_API_URL` (backend URL + API base) and `VITE_TTS_URL`
(TTS service URL) in Vercel environment variables, then redeploy. After the
frontend URL is known, update `CORS_ORIGIN`/`CORS_ORIGINS` on Render to that
exact origin.

## Security & privacy

- Candidate data is PII: consent before photo/voice/AI evaluation, minimum
  collection, retention/deletion workflow, RBAC on every backend route,
  private (non-public, unguessable) file storage. Details:
  `docs/SECURITY_AND_PRIVACY.md`.
- ⚠️ **Known repo debt:** 19 candidate photos under `backend/storage/` and
  hundreds of generated MP3s under `tamil-tts/generated_audio/` were
  committed before this build. `.gitignore` now blocks new ones, but
  already-tracked files remain until the owner approves removal
  (`git rm --cached`, plus history rewrite if they must leave git history).
  They have deliberately **not** been deleted silently.
- Secrets live only in env/platform stores. Demo/seed data is labelled demo;
  AI fallback scoring is labelled as rubric/manual.

## Honest limits

- Edge TTS synthesis depends on an upstream online service (no API key);
  keep the frontend browser-speech fallback for outages.
- Without `AI_API_KEY`, evaluation is rubric/manual — useful, but not AI.
- Without SMTP, no emails are sent; WhatsApp/SMS are not implemented.
- Free-tier hosting (spin-down, ephemeral disk, expiring DB) is demo-grade,
  not production-grade, until upgraded.
- Audit of the pre-build state and remaining work:
  `docs/AUDIT.md`, `docs/IMPLEMENTATION_CHECKLIST.md`.

## Author

Built by [Rithish Krishna A](https://github.com/Rithishkrish25) — Full Stack & AI Engineer.
