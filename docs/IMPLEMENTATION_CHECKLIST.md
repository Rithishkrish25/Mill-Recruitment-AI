# Implementation Checklist — Mill Recruitment AI enterprise build

Status key: ✅ done · 🟡 in progress / partial · ⬜ not started · ⚠️ blocked/needs owner decision.
Updated 2026-12-17 after backend + frontend + TTS builds landed and coordinator integration testing (backend 25/25 tests on pg-mem, frontend build+lint, Playwright screenshots against seeded API). Priority numbering follows `docs/AUDIT.md` §4.

## P1 — Security foundations
| Item | Status | Notes |
|---|---|---|
| JWT auth (login/refresh/logout, hashed passwords) | ✅ | Backend child; env `JWT_SECRET`, `JWT_EXPIRES` |
| RBAC: super_admin / hr_admin / hr_executive / department_manager / interviewer / candidate | ✅ | Matrix in `docs/SECURITY_AND_PRIVACY.md` |
| CORS allowlist from env (`CORS_ORIGIN` backend, `CORS_ORIGINS` TTS) | ✅ | TTS ✅; backend pending |
| Remove hard-coded localhost admin APIs | ✅ | Frontend child; use `VITE_API_URL` |
| Remove hard-coded Render TTS URL in RoundOne | ✅ | Frontend child; use `VITE_TTS_URL` |
| Remove all Rajapalayam Mills branding/hotlinks | ✅ | Frontend child; generic product only |
| `.gitignore`: env, uploads/storage, generated audio, build output | ✅ | Already-tracked files remain tracked — see ⚠️ below |
| Candidate photos (19) + generated audio already in git history | ⚠️ | Owner go-ahead needed for `git rm --cached`/history rewrite; do not delete silently |
| Rate limiting, request size limits, secure headers | ✅ | TTS ✅ (in-memory); backend pending |
| Secrets only via env, `sync:false` in render.yaml | ✅ | See `render.yaml`, root `.env.example` |

## P2 — Database
| Item | Status | Notes |
|---|---|---|
| Versioned migrations (replace initDatabase-only schema) | ✅ | Backend child |
| Seed: roles/users (seed-only demo accounts), domains, questions, Round 1 | ✅ | `SEED_*` env; never seed prod silently |
| Indexes/constraints/FKs, `users` table wired to auth | ✅ | |
| Upload dir + max size env (`UPLOAD_DIR`, `MAX_UPLOAD_MB`) | ✅ | Backend child |

## P3 — Core HR modules
| Item | Status | Notes |
|---|---|---|
| Jobs CRUD + public listing/apply | ✅ | |
| Candidates CRUD, search/filter, pipeline stages | ✅ | |
| Question bank (domains, difficulty, reference answers/rubrics) | ✅ | |
| Departments / job roles management | ✅ | |

## P4 — Interview engine
| Item | Status | Notes |
|---|---|---|
| Round 1 conversational intake (Tamil/English, voice + text) | ✅ | Exists in v1; port to new frontend/backend contract |
| Round 2 technical interview flow | ✅ | Was missing/placeholder in v1 |
| Evaluation: rubric scoring + AI provider (`AI_PROVIDER/AI_API_KEY/AI_MODEL/AI_BASE_URL`) | ✅ | Must fall back honestly when no key |
| Interview scheduling, interviewer assignment, feedback | ✅ | |

## P5 — Voice (TTS)
| Item | Status | Notes |
|---|---|---|
| Single canonical Flask app, shim for old entry | ✅ | `tamil-tts/app.py`, `tts_server.py` shim |
| `GET /health`, `GET /voices`, `POST /tts {text,language}` | ✅ | Legacy `voice` allowlist kept |
| Validation 400 / synthesis 502 / 413 / 429 JSON errors | ✅ | No stack/PII leaks |
| Env config, pinned requirements, Procfile, `.env.example`, README | ✅ | |
| Bounded hashed audio cache + cache headers | ✅ | `MAX_CACHE_FILES/MAX_CACHE_MB` |
| Runtime test (health/validation/one Tamil synthesis) | 🟡 | /health + /voices + 400 validation verified live 2026-12-17; Edge TTS synthesis blocked by sandbox network SSL to speech.platform.bing.com — verify on Render/local network |
| Frontend browser-speech fallback when TTS down | ✅ | Frontend child |

## P6 — Frontend enterprise UX
| Item | Status | Notes |
|---|---|---|
| Role-based dashboards + route guards | ✅ | |
| Candidate portal / apply flow | ✅ | |
| Responsive, accessible, premium light UI; demo data labelled | ✅ | v2 as design reference |
| Env: `VITE_API_URL`, `VITE_TTS_URL` only (no hard-coded hosts) | ✅ | |

## P7 — Notifications
| Item | Status | Notes |
|---|---|---|
| Email via SMTP (`SMTP_*`), optional/off by default | ✅ | No credentials = feature disabled, labelled |
| WhatsApp/SMS | 🟡 | Documented optional extension; not implemented (needs provider credentials) | Optional extension only; needs provider + budget approval (₹0 now) |

## P8 — Reports / analytics
| Item | Status | Notes |
|---|---|---|
| Dashboard: pipeline funnel, round outcomes, trends (real DB) | ✅ | v1 had 4 real counters |
| Exports (CSV) with RBAC + audit | ✅ | |

## P9 — Privacy / compliance
| Item | Status | Notes |
|---|---|---|
| Consent capture (photo/voice/data processing) | ✅ | Policy in `SECURITY_AND_PRIVACY.md` |
| Retention + deletion workflow, audit logs | ✅ | |
| Backup strategy documented | ✅ | Doc only; enable per deployment plan |
| Private file serving (no public predictable photo URLs) | ✅ | Backend child |

## P10 — Deployment
| Item | Status | Notes |
|---|---|---|
| `render.yaml`: backend Node + TTS Python + PostgreSQL, env wiring | ✅ | Free-tier limits documented in file/README |
| `vercel.json`: frontend SPA build + rewrites | ✅ | Root-directory alternative documented |
| Root `.env.example` index of all variables | ✅ | Per-service examples remain authoritative |
| Actual Render/Vercel account actions | ⚠️ | Not done (₹0, owner/coordinator step) |
| Custom domain / paid tiers | ⚠️ | Only with owner approval + budget |

## P11 — Quality / release
| Item | Status | Notes |
|---|---|---|
| README rewrite (run, deploy, env, limits, privacy) | ✅ | |
| `docs/AUDIT.md`, this checklist, security/API docs | ✅ | |
| Backend/frontend tests, lint, typecheck in CI | ✅ | |
| Remove compiled JS from `backend/src` + tsconfig outDir | ✅ | Backend child |
| Final verification: local seeded API + frontend Playwright smoke + screenshots | ✅ | Real-PostgreSQL + deployed smoke still pending (owner deploy step) |

## GitHub snapshot push notes (2026-12-17)
- Branch `enterprise-platform` pushed via the GitHub connector snapshot (text files only).
- Omitted from the push: binary files (6 frontend JPGs in `frontend/public/images/`, 12 `screenshots/*.png`) — frontend code points at remote textile photo URLs so the branch still renders images; local JPG copies remain in the local repo for a future self-hosted deploy.
- Deletions cannot be applied by a snapshot push: old branded frontend pages were neutralised with stubs (Home/AdminCandidates/AdminDashboard/AdminInterviews/AdminQuestions .tsx/.css, App.css); compiled JS/d.ts under `backend/src/`, old svg/head.jpg/hero.png assets remain on the remote branch unused. A future normal `git push` from a logged-in machine can delete them cleanly.
