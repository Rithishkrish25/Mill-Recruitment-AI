# Audit — Mill Recruitment AI (state before the enterprise build)

Date: 2026-12-17 · Branch: `enterprise-platform` · Scope: the existing
`frontend/` (React+Vite+TS), `backend/` (Node+Express+TS+PostgreSQL),
`tamil-tts/` (Python Flask + Edge TTS), plus the separate v2 frontend at
`~/workspace/projects/mill-recruitment-ai-v2`. This describes the project
**before** the parallel backend/frontend rebuild; statuses for the new build
live in `IMPLEMENTATION_CHECKLIST.md`. Facts below were verified by reading
the files named; anything not verified is labelled as such.

> Product positioning: this is a **generic** Mill Recruitment AI product. It
> is not built for, and must not be branded as, Rajapalayam Mills or any other
> specific company (see branding findings).

## 1. What exists

### Frontend (`frontend/src`)
- Pages: `Home.tsx`, `RoundOne.tsx` (very large, ~4,400 lines),
  `AdminDashboard.tsx`, `AdminCandidates.tsx`, `AdminInterviews.tsx`,
  `AdminQuestions.tsx`, each with ad-hoc CSS. No shared component library,
  layout, auth screens, or design system.
- Routes (`App.tsx`): `/`, `/round-one`, `/admin`, `/admin/candidates`,
  `/admin/interviews`, `/admin/questions`. No login, no route guards, no
  candidate portal, no jobs/apply pages, no Round 2 page.
- `services/api.ts` uses `VITE_API_URL` (fallback `http://localhost:5000/api`)
  for Round 1 / candidate / interview / photo calls.

### Backend (`backend/src`)
- Express app (`server.ts`) mounting route modules directly — there are **no
  controllers, services, middleware, validators, or auth modules**; SQL and
  business logic live inside route files.
- Route groups: `/api/job-roles`, `/api/domains`, `/api/questions`,
  `/api/candidates`, `/api/interviews`, `/api/interview-rounds`,
  `/api/candidate-answers`, `/api/evaluations`, `/api/round-one`,
  `/api/dashboard`, plus `GET /api/health` (checks DB with `SELECT NOW()`).
- Config: `config/database.ts` (pg Pool from `DATABASE_URL`),
  `config/initDatabase.ts` (creates tables + seeds Round 1 questions),
  `config/schema.sql` (partial duplicate of the schema),
  `config/seedRoundOne.ts`.
- Candidate photo upload via multer (5 MB, image mimetype check) into
  `backend/storage/candidate-photos/`, served publicly via
  `express.static` at `/uploads`.
- `package.json` scripts: `dev`/`start` run TypeScript via `tsx`
  (`tsx src/server.ts`), `build` is `tsc`, `db:init` runs initDatabase.
  `tsconfig.json` has no `outDir`/`rootDir`, so `tsc` emits beside sources.

### Database
Tables created by `initDatabase.ts`: `job_roles`, `domains`, `candidates`
(+ `candidate_photo_url`, `candidate_level` added by `ALTER TABLE`),
`interviews`, `interview_rounds`, `questions`, `candidate_answers`,
`answer_evaluations`, `users`, `round_one_questions`, `round_one_answers`.
Relationships: interviews→candidates/job_roles/domains; rounds→interviews
(cascade); answers→rounds/questions; evaluations→answers (unique);
round_one_answers→candidates/interviews/rounds/round_one_questions (unique
per round+question). There is **no migration system/versioning** — schema
changes are `CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS` in
init code plus a stray root `candidate_photo_migration.sql` (duplicates the
photo column). `schema.sql` is already out of sync (missing round-one tables
and the two candidate columns).

### TTS (`tamil-tts/`, before this build's hardening)
Two near-duplicate entry files: `app.py` (~90 lines) and `tts_server.py`
(~138 lines, same logic plus an unused subprocess `generate_audio` helper).
`POST /tts {text, voice}` with 3 retries, UUID MP3s in `generated_audio/`.
No `/health`, no `/voices`, open CORS (`CORS(app)`), arbitrary caller-chosen
voice, request text printed to logs, no length/rate limits, unbounded audio
accumulation. `requirements.txt` was unpinned (Flask, flask-cors, edge-tts,
gunicorn — the gunicorn line itself was present and well-formed, just
unversioned).

### v2 frontend (`mill-recruitment-ai-v2`, separate folder)
Fresh generic demo: React+Vite+TS single app (`src/App.tsx`, `src/lib.ts`)
with job listings, application flow with explainable match scoring,
Tamil/English voice interview UI, HR dashboard/question bank — all
**localStorage demo data, no backend**, browser speech for Tamil, demo data
labelled in UI. Has `tests/logic.test.mjs`, screenshots, and local
`dist/`/`node_modules/`. Its README confirms v1 branding was removed there
and v1 admin pages hard-coded localhost. It is a design/UX reference for the
rebuild, not a deployable full-stack app.

## 2. Verified problems (needs fixing)

| # | Finding | Evidence |
|---|---------|----------|
| 1 | Admin pages hard-code `http://localhost:5000/api`, so admin data flows cannot work on any deployed site | `AdminDashboard.tsx`, `AdminCandidates.tsx`, `AdminInterviews.tsx`, `AdminQuestions.tsx` line ~5 each |
| 2 | Round 1 hard-codes a Render TTS URL (`https://mill-recruitment-ai-1.onrender.com/tts`) instead of `VITE_TTS_URL`, and sends raw `voice` not `language` | `RoundOne.tsx` `speakText()` |
| 3 | Rajapalayam Mills branding + hotlinked images from `rajapalayammills.co.in` (banner5/7/10/12.jpg), "RAJAPALAYAM MILLS LIMITED / SINCE 1936", RM logo | `frontend/src/pages/Home.tsx` (top of file + hero). Must stay removed; generic product only |
| 4 | No authentication or authorization anywhere: open `cors()`, no auth middleware, admin APIs and candidate PII (incl. photos via public `/uploads`) reachable by anyone who can reach the API | `backend/src/server.ts`; route files have no guards |
| 5 | `users` table exists (name/email/password_hash/role) but is **unused** — no auth routes reference it | schema/initDatabase define it; `server.ts` mounts no auth/user routes |
| 6 | Round 2 is effectively missing: no Round 2 page/route in the frontend; backend only has generic rounds/answers/evaluations CRUD and renames round types ("Basic Information"→Basic, "Technical Interview"→Technical) for display | `App.tsx` routes; `interviewRoutes.ts` rounds query |
| 7 | "AI" evaluation is not AI: `POST /api/evaluations` just stores a caller-supplied score/feedback with `evaluated_by` defaulting to `'ai'`; no AI provider call or env config | `evaluationRoutes.ts` |
| 8 | Compiled output committed inside `backend/src/**`: `.js`, `.d.ts`, `.js.map`, `.d.ts.map` beside every `.ts` (tsconfig has no outDir) | `backend/src` listing |
| 9 | **19 candidate photos** committed under `backend/storage/candidate-photos/*.jpg` — privacy risk; anyone with repo access has candidate images | `backend/storage` listing (counted 19) |
| 10 | Hundreds of generated `tamil-tts/generated_audio/*.mp3` plus test MP3s (`api-test.mp3`, `tamil-test.mp3`, …) and `frontend/test.mp3` committed | `tamil-tts/` listing |
| 11 | No migrations; schema drift between `schema.sql`, `initDatabase.ts`, and root `candidate_photo_migration.sql` | see Database above |
| 12 | Dashboard stats are real DB counts (candidates, interviews, active questions, active domains) — good — but only 4 counters, no pipeline/funnel/trends, and the page fetching them uses the hard-coded localhost URL | `dashboardRoutes.ts`; `AdminDashboard.tsx` |
| 13 | Env surface is minimal/undocumented: backend reads only `PORT` + `DATABASE_URL`; no `.env.example`, no CORS origin config, no JWT/SMTP/AI/upload config; frontend only `VITE_API_URL` | `server.ts`, `database.ts`, `services/api.ts` |
| 14 | No deployment config in repo before this build: no `render.yaml`, no `vercel.json`, no Procfile; backend `start` runs `tsx` (dev runner) in production | repo root listing; `backend/package.json` |
| 15 | Weak validation/error handling: route-level ad-hoc checks, `SELECT *` responses (full candidate rows incl. phone/email/address/blood group), photo filename = candidate id (predictable, public URL), no rate limiting, no audit log, no consent/retention handling | route files; `candidateRoutes.ts` |
| 16 | No tests in the main repo (backend `test` script is the npm placeholder that exits 1); only v2 has logic tests | `backend/package.json`; v2 `tests/` |
| 17 | TTS issues listed in §1 (duplication, open CORS, PII in logs, unbounded cache, arbitrary voice, no health endpoint) | `tamil-tts/app.py`, `tts_server.py` |

## 3. Completed / partially completed / missing

**Completed (usable as-is or as reference)**
- Round 1 conversational intake concept: seeded Tamil/English questions,
  voice answers (browser speech recognition), photo capture, summary/edit/
  confirm flow (`RoundOne.tsx`, `roundOneRoutes.ts`, init seed).
- Core CRUD route groups and relational schema skeleton (§1).
- Dashboard count queries against real data.
- v2 generic demo UX/design direction + honest demo labelling.
- Tamil TTS synthesis approach (Edge TTS, Pallavi/Neerja voices) — hardened
  in this build, see `tamil-tts/README.md`.

**Partially completed**
- Questions/domains/job-roles admin (CRUD exists; localhost URLs, no auth).
- Interview rounds/answers/evaluations data model (no real Round 2 flow, no
  real evaluation engine).
- Candidate photo upload (works; public/predictable storage, photos in repo).
- Health check (backend `/api/health` exists; TTS had none).

**Missing / to implement (enterprise build)**
Auth + RBAC (super_admin, hr_admin, hr_executive, department_manager,
interviewer, candidate), migrations, jobs/applications pipeline, Round 2
technical interview + rubric/AI evaluation with honest fallback, scheduling,
notifications (email; WhatsApp/SMS optional), reports/exports, audit logs,
consent + retention + data-subject handling, file storage hardening, tests,
CI, deployment config (this build), docs (this build), removal of branding
and hard-coded URLs, env-driven config everywhere.

## 4. Priority order for the rebuild

Mapped to the master-prompt priority sequence (coordinator to reconcile exact
numbering if the master prompt differs):

1. **P1 Security foundations** — auth/RBAC, CORS allowlist, env config,
   remove hard-coded URLs/branding, stop committing PII/audio.
2. **P2 Database** — migrations, seed, relationships/indexes, users wired.
3. **P3 Core HR modules** — jobs, candidates, pipeline, question bank.
4. **P4 Interview engine** — Round 1 port, Round 2, evaluation/rubric.
5. **P5 Voice** — hardened TTS service + frontend `VITE_TTS_URL` + fallback.
6. **P6 Frontend enterprise UX** — role dashboards, responsive, demo labelling.
7. **P7 Notifications** — SMTP email; WhatsApp/SMS as optional extension.
8. **P8 Reports/analytics** — funnel, exports, dashboard depth.
9. **P9 Privacy/compliance** — consent, retention, audit, backup.
10. **P10 Deployment** — Render (backend+TTS+Postgres), Vercel (frontend),
    free-tier limits documented honestly.
11. **P11 Quality** — tests, lint/typecheck, README/docs, release checklist.

## 5. Honest limits of this audit

Read-only file inspection; the old app was not executed for this audit, and
live deployments/DB contents were not inspected. Line counts are approximate.
Counts verified: 19 candidate photos; generated audio described as
"hundreds" from the directory listing (exact count not tallied). Parallel
backend/frontend rebuild work landing on this branch is out of scope here and
may already supersede parts of §2–§3 — the coordinator updates final statuses
in `IMPLEMENTATION_CHECKLIST.md`.
