# Security & Privacy — Mill Recruitment AI

Generic product guidance; adapt with legal review before processing real
candidates for a real organisation. This is not legal advice.

## Principles
- Collect the minimum candidate data needed for hiring; label demo/seed data
  as demo everywhere it appears.
- No candidate PII, photos, voice recordings, or generated audio in git.
  ⚠️ **Known debt:** 19 candidate photos under `backend/storage/` and
  hundreds of `tamil-tts/generated_audio/*.mp3` are already tracked.
  `.gitignore` stops new ones; removing tracked files/history needs the
  owner's explicit go-ahead (`git rm --cached`, and history rewrite +
  force-push if they must leave history — coordinate, it rewrites SHAs).
- Secrets only in environment variables / platform secret stores. Never in
  code, docs, screenshots, or chat. Rotate `JWT_SECRET` and DB credentials
  if ever exposed.

## Consent
- Before photo capture, voice answers, or AI evaluation, show a short
  Tamil+English notice: what is collected, why, who sees it, retention
  period, and how to request deletion. Record consent (timestamp, version)
  with the candidate/application.
- AI evaluation must be disclosed; a human must be able to review/override
  scores. When no AI key is configured, rubric/manual scoring is used and
  labelled as such — never present fallback scores as AI output.

## RBAC matrix (target)
| Capability | super_admin | hr_admin | hr_executive | department_manager | interviewer | candidate |
|---|---|---|---|---|---|---|
| Manage users/roles/settings | ✅ | — | — | — | — | — |
| Jobs & question bank | ✅ | ✅ | view | view (own dept) | view | view public |
| Candidates & pipeline | ✅ | ✅ | ✅ | own dept | assigned only | own profile |
| Interviews & evaluation | ✅ | ✅ | schedule | own dept | assigned | own rounds |
| Reports/exports | ✅ | ✅ | limited | own dept | — | — |
| Audit logs | ✅ | view | — | — | — | — |

Enforce on the backend for every route (frontend guards are UX only).
Candidates must never enumerate other candidates; file/photo access must be
authenticated and authorised, with unguessable names — no public static
`/uploads` of candidate photos in production.

## Uploads
- Allowlist types (images for photos; PDF/DOCX if resumes are added),
  verify content type server-side, cap size (`MAX_UPLOAD_MB`), store outside
  the repo (`UPLOAD_DIR`; object storage for real deployments — Render free
  disk is ephemeral), random file names, virus-scan if handling resumes at
  scale.

## Data retention (suggested defaults — owner to confirm)
- Unsuccessful candidates: delete/anonymise after 12 months unless consent
  for talent pool.
- Voice audio/transcripts: shortest period that supports review (e.g.
  90 days), then delete audio, keep scores/feedback.
- Backups expire on the same schedule; deletion requests propagate to
  backups on rotation.

## Application security checklist
- Passwords hashed (bcrypt/argon2), JWT short-lived + refresh rotation,
  login rate limiting, CORS allowlist, helmet-style headers, input
  validation, parameterised SQL only, no `SELECT *` PII responses, audit log
  for admin actions/exports, dependency updates, error responses without
  stack traces or PII. TTS logs must never contain request text.

## Backups
- PostgreSQL: use provider backups where the plan supports them (Render free
  Postgres is time-limited — see README); otherwise scheduled `pg_dump` to
  private object storage, encrypted, with a tested restore. Back up uploads
  alongside the DB. Test restore before go-live, not after an incident.
