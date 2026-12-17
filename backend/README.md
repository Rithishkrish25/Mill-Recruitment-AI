# Mill Recruitment AI — Backend

Node + Express 5 + TypeScript (ESM) + PostgreSQL (`pg`). No new runtime
dependencies were added for the enterprise build: password hashing is Node
`crypto` scrypt, JWT is manual HS256, CSV/XLSX export and the SMTP sender are
implemented with built-ins. `pg-mem` is a **devDependency** used only for
tests / `ALLOW_INMEMORY_DB` local demo.

## Run
```bash
npm install --ignore-scripts
cp .env.example .env   # set DATABASE_URL, JWT_SECRET, CORS_ORIGIN
npm run db:migrate     # versioned migrations (also run on boot by default)
npm run db:seed        # base seed (opt-in); SEED_DEMO_DATA=true adds ~150 demo candidates
npm run dev            # tsx watch (development)
npm run build && npm start   # production: node dist/server.js (Render-suitable)
npm test               # integration tests (pg-mem, no Postgres needed)
```
Render: build command `npm install --ignore-scripts && npm run build`,
start command `npm start`, env `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGIN`
(frontend origin), `NODE_ENV=production`. Migrations run on boot unless
`RUN_MIGRATIONS_ON_BOOT=false`.

Local demo without Postgres: `ALLOW_INMEMORY_DB=true npm run dev` then the API
runs on an ephemeral in-memory DB (data lost on restart; forbidden in production).
Seed it in the same process only via tests, or use a real Postgres for demo data.

## Layout
- `src/app.ts` Express app (no listen) · `src/server.ts` boot + migrations + listen
- `src/config/env.ts` env config · `src/config/database.ts` pg pool / pg-mem switch
- `src/lib/` auth+RBAC+audit+notify, utils/validation/pipeline, evaluation engine, CSV, XLSX, mail
- `src/routes/` one router per resource (see `API.md`)
- `src/db/migrate.ts` migration runner · `src/db/seed.ts` + `seedData.ts`
- `migrations/*.sql` versioned, tracked in `schema_migrations`, transactional per file
- `tests/api.test.ts` integration tests

## Schema mapping (legacy names kept)
| Enterprise concept | Table |
|---|---|
| departments | `departments` (new) mirrored to legacy `domains` |
| interview questions | `questions` (alias view `interview_questions`) |
| interview answers | `candidate_answers` (alias view `interview_answers`) |
| question format mcq/text/voice | `questions.response_type` (`question_type` keeps legacy BASIC/DOMAIN scope) |
| roles/permissions | role enum in code + permission map (`src/lib/auth.ts`), no tables |
New tables: `organizations, departments, vacancies, applications,
candidate_documents, question_categories, interview_assignments,
interview_round_questions, candidate_status_history, notifications,
onboarding_records, audit_logs, import_jobs, password_reset_tokens,
interview_evaluations` (+ existing `answer_evaluations` kept per-answer).

Migrations never drop tables/data. Candidate phone/email have **non-unique**
indexes on purpose: legacy data may contain duplicates, so a unique index
could fail to build; duplicates are detected in the app layer (409 with the
existing candidate id/code). One application per candidate+vacancy **is** a
DB unique index (new table, safe).

## Seed data
Base seed: 1 organization, 18 departments (the brief listed 18 names),
~43 job roles, 8 question categories, 42-question bank (department technical
MCQ+text with reference concepts), 24 vacancies, one demo user per role:
`admin@mill.local` (super_admin), `hr.admin@mill.local`, `hr.exec@mill.local`,
`manager.spinning@mill.local`, `interviewer@mill.local`, `candidate@mill.local`.
Password: `SEED_ADMIN_PASSWORD` env or demo default `Demo@12345`
(**change before any real deployment**).
`SEED_DEMO_DATA=true` additionally seeds ~150 candidates/applications/
interviews/onboarding across stages, departments and dates, labelled
`source='demo_seed'`. Seed is idempotent.

## Evaluation / AI honesty
Default evaluator is a deterministic rubric (reference-concept coverage,
MCQ correctness, depth/structure) producing technical/relevance/understanding/
practical/problem-solving/communication scores, strengths, gaps, follow-ups
and a recommendation for HR. If `AI_API_KEY` + `AI_MODEL` + `AI_BASE_URL`
(OpenAI-compatible: Groq/OpenRouter/Gemini-style) are set, an LLM pass is
attempted with timeout; any failure falls back to the rubric and the result
is labelled `method='rubric_fallback'` (vs `llm` / `rubric`).
`GET /api/ai/status` reports the real configuration. No protected attributes
are used in scoring; the score is a recommendation, not an automatic decision.

Email is sent only when `SMTP_*` env vars are configured (built-in minimal
SMTP client, AUTH LOGIN, implicit TLS with `SMTP_SECURE=true`); otherwise
password-reset honestly reports `emailSent:false` (token shown in response
meta only outside production, for local testing).

## Security notes
- Public static `/uploads` serving was **removed**. Photos/documents are
  served only via auth-checked routes; documents live under
  `UPLOAD_DIR/documents/<candidateId>/`. Legacy photo rows pointing at
  `/uploads/candidate-photos/<file>` are still served by basename through
  `GET /api/candidates/:id/photo`. Existing files in `storage/` were not moved.
- CORS allowlist via `CORS_ORIGIN` (required in production), security headers,
  JSON body limit, in-memory rate limiting (auth stricter).
- Audit log rows are written for auth events and key mutations/exports.

## Testing / verification limits
`npm test` runs 25 integration tests against the real Express app with
migrations + seed on **pg-mem** (in-memory Postgres-compatible engine), because
no Postgres/Docker is available on the dev machine. SQL was kept
pg-mem-compatible where it does not hurt real Postgres (aggregate joins
instead of correlated subqueries; day/month bucketing in JS instead of
`date_trunc`/`to_char`; `gen_random_uuid` registered in pg-mem, native in
Postgres 13+). **Not yet verified against a real PostgreSQL server** — run
`npm run db:migrate && npm run db:seed` once against the target database
before go-live. SMTP sending and LLM evaluation are implemented but not
verified against live services (no credentials); both degrade honestly.

Known leftovers for the coordinator: compiled `.js/.d.ts/.map` files committed
under `src/` from before (build output now goes to `dist/`, gitignored);
unused `react-router-dom` dependency in this backend package.
