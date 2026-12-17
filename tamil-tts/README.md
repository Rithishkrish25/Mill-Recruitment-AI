# Tamil TTS Service

Flask + Microsoft Edge TTS (`edge-tts`) micro-service that reads interview
questions aloud in Tamil or English for Mill Recruitment AI. It is a generic
service; it is not affiliated with any specific mill or company.

> Synthesis calls the Edge TTS online service, so it needs outbound internet.
> There is no API key. Availability/terms are those of the upstream service —
> treat this as a best-effort voice layer, and keep a browser
> `speechSynthesis` fallback in the frontend.

## Endpoints

| Method | Path      | Description |
|--------|-----------|-------------|
| GET    | `/health` | `{"status":"ok","service":"tamil-tts",...}` |
| GET    | `/voices` | Configured Tamil/English voices |
| GET    | `/`       | Service info |
| POST   | `/tts`    | `{"text":"...","language":"ta"\|"en"}` → `audio/mpeg` |

Legacy clients may send `{"text":"...","voice":"ta-IN-PallaviNeural"}`; only
allowlisted voices are accepted. Errors are JSON:
`400` validation (empty/too-long text, bad language/voice), `413` body too
large, `429` rate limited, `502` synthesis failure. No stack traces or request
text are returned or logged (text can contain candidate PII; only its length,
language and voice are logged).

Audio responses carry `Cache-Control: public, max-age=86400` and an
`X-TTS-Cache: HIT|MISS` header. Identical text+voice pairs are served from a
bounded on-disk cache (SHA-256 file names, pruned oldest-first to
`MAX_CACHE_FILES` / `MAX_CACHE_MB`), so the cache cannot grow without limit.

## Run locally

```bash
cd tamil-tts
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env             # optional; defaults work for local dev
python app.py                    # http://localhost:8000
```

Production (Render etc.): `gunicorn app:app --bind 0.0.0.0:$PORT --workers 1 --threads 4 --timeout 120`
(see `Procfile` and the repo-root `render.yaml`). One worker keeps the
in-memory rate limiter coherent; threads handle concurrent synthesis.

## Examples

```bash
curl http://localhost:8000/health
curl http://localhost:8000/voices

# Tamil
curl -X POST http://localhost:8000/tts \
  -H "Content-Type: application/json" \
  -d '{"text":"வணக்கம், உங்கள் பெயர் என்ன?","language":"ta"}' \
  --output tamil.mp3

# English
curl -X POST http://localhost:8000/tts \
  -H "Content-Type: application/json" \
  -d '{"text":"Welcome. Please tell us about your experience.","language":"en"}' \
  --output english.mp3

# Validation error (400)
curl -X POST http://localhost:8000/tts \
  -H "Content-Type: application/json" -d '{"text":"","language":"ta"}'
```

## Configuration

All settings are environment variables — see `.env.example`:
`PORT`, `CORS_ORIGINS` (allowlist; set the real frontend origin in
production, never `*` for a public deployment), `TTS_VOICE_TA`,
`TTS_VOICE_EN`, `MAX_TEXT_LENGTH`, `MAX_REQUEST_BYTES`,
`RATE_LIMIT_PER_MINUTE`, `TTS_TIMEOUT_SECONDS`, `TTS_MAX_ATTEMPTS`,
`AUDIO_CACHE_ENABLED`, `AUDIO_CACHE_DIR`, `MAX_CACHE_FILES`, `MAX_CACHE_MB`,
`LOG_LEVEL`.

## Notes / known debt

- `app.py` is the single canonical entry point; `tts_server.py` is a thin
  compatibility shim importing it.
- Hundreds of previously generated `generated_audio/*.mp3` files and test
  MP3s are already tracked in git. They are **not** deleted here (owner
  decision); `.gitignore` now prevents new ones being added. Removing tracked
  files needs `git rm --cached` (and history rewrite if they must leave
  history) with the owner's go-ahead.
- Rate limiting is in-memory and per-instance. Behind multiple instances use
  a gateway/shared limiter.
