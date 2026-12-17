# API Overview

Pointer document — the authoritative backend API reference is
`backend/API.md` (written by the backend build). Do not duplicate endpoint
detail here; update this page only for cross-service contracts.

## Services
| Service | Base (env) | Health | Notes |
|---|---|---|---|
| Backend API (Node/Express) | `VITE_API_URL` (frontend) | `GET /health` per contract (v1 used `/api/health`) | JWT + RBAC; roles: super_admin, hr_admin, hr_executive, department_manager, interviewer, candidate |
| Tamil TTS (Flask) | `VITE_TTS_URL` (frontend) | `GET /health` | `POST /tts {"text","language":"ta"\|"en"}` → `audio/mpeg`; `GET /voices`; see `tamil-tts/README.md` |

## Contract rules
- Frontend reads hosts only from `VITE_API_URL` / `VITE_TTS_URL` — no
  hard-coded localhost or Render URLs in components.
- Errors are JSON with a human-readable `message`; no stack traces or PII.
- Backend env: `PORT`, `DATABASE_URL`, `CORS_ORIGIN`, `JWT_SECRET`,
  `JWT_EXPIRES`, `UPLOAD_DIR`, `MAX_UPLOAD_MB`, `AI_PROVIDER`, `AI_API_KEY`,
  `AI_MODEL`, `AI_BASE_URL`, `SMTP_*`, `SEED_*` (see root `.env.example`).
