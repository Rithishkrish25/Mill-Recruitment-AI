"""Mill Recruitment AI - Tamil/English text-to-speech service.

Canonical entry point (consolidates the former app.py and tts_server.py;
tts_server.py is now a thin compatibility shim importing this module).

Contract:
    GET  /health  -> {"status": "ok", "service": "tamil-tts", ...}
    GET  /voices  -> configured Tamil/English voices
    POST /tts     -> {"text": "...", "language": "ta" | "en"}
                     (legacy {"voice": "ta-IN-PallaviNeural"} also accepted
                      if the voice is on the allowlist)
                     200 audio/mpeg | 400 validation | 429 rate limit
                     502 synthesis failure (JSON, no stack traces)

Configuration is environment-only; see .env.example. Request text is never
logged (it can contain candidate PII); only length/language/voice are.
"""

import asyncio
import hashlib
import logging
import os
import threading
import time
from collections import defaultdict, deque
from pathlib import Path

import edge_tts
from flask import Flask, jsonify, request, send_file
from flask_cors import CORS

logging.basicConfig(
    level=os.environ.get("LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger("tamil-tts")

BASE_DIR = Path(__file__).resolve().parent


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except (TypeError, ValueError):
        logger.warning("Invalid integer for %s; using default %s", name, default)
        return default


# --------------------------------------------------------------------------
# Configuration
# --------------------------------------------------------------------------
PORT = _env_int("PORT", 8000)
MAX_TEXT_LENGTH = _env_int("MAX_TEXT_LENGTH", 1000)
MAX_REQUEST_BYTES = _env_int("MAX_REQUEST_BYTES", 64 * 1024)
RATE_LIMIT_PER_MINUTE = _env_int("RATE_LIMIT_PER_MINUTE", 60)
TTS_TIMEOUT_SECONDS = _env_int("TTS_TIMEOUT_SECONDS", 30)
TTS_MAX_ATTEMPTS = max(1, _env_int("TTS_MAX_ATTEMPTS", 3))
CACHE_ENABLED = os.environ.get("AUDIO_CACHE_ENABLED", "true").lower() not in (
    "0",
    "false",
    "no",
)
MAX_CACHE_FILES = _env_int("MAX_CACHE_FILES", 200)
MAX_CACHE_MB = _env_int("MAX_CACHE_MB", 100)

_cache_dir_env = os.environ.get("AUDIO_CACHE_DIR", "generated_audio")
AUDIO_CACHE_DIR = (
    Path(_cache_dir_env)
    if os.path.isabs(_cache_dir_env)
    else BASE_DIR / _cache_dir_env
)

VOICES = {
    "ta": os.environ.get("TTS_VOICE_TA", "ta-IN-PallaviNeural"),
    "en": os.environ.get("TTS_VOICE_EN", "en-IN-NeerjaNeural"),
}
# Additional well-known voices callers may explicitly request (legacy clients
# sent a raw "voice" field). Anything outside this set is rejected so the
# endpoint cannot be used as an arbitrary-voice proxy.
ALLOWED_VOICES = {
    VOICES["ta"],
    VOICES["en"],
    "ta-IN-ValluvarNeural",
    "en-IN-PrabhatNeural",
}
LANGUAGE_ALIASES = {
    "ta": "ta",
    "ta-in": "ta",
    "tamil": "ta",
    "en": "en",
    "en-in": "en",
    "english": "en",
}

_cors_env = os.environ.get(
    "CORS_ORIGINS", "http://localhost:5173,http://localhost:3000"
)
CORS_ORIGINS = [o.strip() for o in _cors_env.split(",") if o.strip()]
if "*" in CORS_ORIGINS:
    logger.warning("CORS_ORIGINS contains '*': any website can call this service")

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = MAX_REQUEST_BYTES
CORS(app, resources={r"/*": {"origins": CORS_ORIGINS}})

if CACHE_ENABLED:
    AUDIO_CACHE_DIR.mkdir(parents=True, exist_ok=True)

# --------------------------------------------------------------------------
# Basic in-memory rate limiting (per client IP, sliding 60s window).
# Suitable for a single instance; use a shared store / gateway limit if the
# service is ever scaled horizontally.
# --------------------------------------------------------------------------
_rate_lock = threading.Lock()
_rate_hits: dict[str, deque] = defaultdict(deque)


def _rate_limited(client: str) -> bool:
    if RATE_LIMIT_PER_MINUTE <= 0:
        return False
    now = time.monotonic()
    with _rate_lock:
        hits = _rate_hits[client]
        while hits and hits[0] <= now - 60:
            hits.popleft()
        if len(hits) >= RATE_LIMIT_PER_MINUTE:
            return True
        hits.append(now)
        return False


# --------------------------------------------------------------------------
# Audio cache: hashed names, bounded by file count and total size.
# --------------------------------------------------------------------------
def _cache_path(text: str, voice: str) -> Path:
    digest = hashlib.sha256(f"{voice}\0{text}".encode("utf-8")).hexdigest()
    return AUDIO_CACHE_DIR / f"{digest}.mp3"


def _prune_cache() -> None:
    """Delete oldest cached files until count/size caps are respected.

    Only this service's own hashed cache files (64-char hex names) are
    eligible; legacy/pre-existing MP3s in the directory are never deleted.
    """
    try:
        files = sorted(
            (
                p
                for p in AUDIO_CACHE_DIR.glob("*.mp3")
                if len(p.stem) == 64
                and all(c in "0123456789abcdef" for c in p.stem)
            ),
            key=lambda p: p.stat().st_mtime,
        )
    except OSError:
        return
    total_bytes = 0
    sizes = {}
    for path in files:
        try:
            sizes[path] = path.stat().st_size
            total_bytes += sizes[path]
        except OSError:
            sizes[path] = 0
    max_bytes = MAX_CACHE_MB * 1024 * 1024
    while files and (len(files) > MAX_CACHE_FILES or total_bytes > max_bytes):
        oldest = files.pop(0)
        try:
            oldest.unlink()
            total_bytes -= sizes.get(oldest, 0)
        except OSError:
            pass


async def _synthesise(text: str, voice: str, output_file: Path) -> None:
    await asyncio.wait_for(
        edge_tts.Communicate(text, voice).save(str(output_file)),
        timeout=TTS_TIMEOUT_SECONDS,
    )
    if not output_file.exists() or output_file.stat().st_size == 0:
        raise RuntimeError("synthesis produced no audio")


def _error(status: int, message: str):
    return jsonify({"success": False, "message": message}), status


# --------------------------------------------------------------------------
# Routes
# --------------------------------------------------------------------------
@app.get("/")
def index():
    return jsonify(
        {
            "service": "Mill Recruitment AI Tamil TTS",
            "endpoints": ["GET /health", "GET /voices", "POST /tts"],
        }
    )


@app.get("/health")
def health():
    return jsonify(
        {
            "status": "ok",
            "service": "tamil-tts",
            "languages": sorted(VOICES.keys()),
            "cacheEnabled": CACHE_ENABLED,
        }
    )


@app.get("/voices")
def voices():
    return jsonify(
        {
            "success": True,
            "data": [
                {"language": lang, "voice": voice}
                for lang, voice in sorted(VOICES.items())
            ],
        }
    )


@app.post("/tts")
def text_to_speech():
    started = time.monotonic()

    if _rate_limited(request.remote_addr or "unknown"):
        return _error(429, "Too many requests; please retry shortly")

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return _error(400, "JSON body with 'text' and 'language' is required")

    text = data.get("text")
    if not isinstance(text, str) or not text.strip():
        return _error(400, "Text is required")
    text = text.strip()
    if len(text) > MAX_TEXT_LENGTH:
        return _error(
            400, f"Text exceeds maximum length of {MAX_TEXT_LENGTH} characters"
        )

    # Resolve voice: explicit allowlisted voice (legacy) wins, else language.
    requested_voice = data.get("voice")
    if requested_voice is not None:
        if requested_voice not in ALLOWED_VOICES:
            return _error(400, "Unsupported voice")
        voice = requested_voice
        language = "ta" if voice.startswith("ta-") else "en"
    else:
        raw_language = str(data.get("language", "ta")).strip().lower()
        language = LANGUAGE_ALIASES.get(raw_language)
        if language is None:
            return _error(400, "Unsupported language; use 'ta' or 'en'")
        voice = VOICES[language]

    output_file = _cache_path(text, voice)
    cache_hit = (
        CACHE_ENABLED
        and output_file.exists()
        and output_file.stat().st_size > 0
    )

    if not cache_hit:
        # Synthesise to the hashed path; when caching is disabled the file
        # is deleted after the response is sent (see call_on_close below).
        AUDIO_CACHE_DIR.mkdir(parents=True, exist_ok=True)
        target = output_file

        last_error = None
        for attempt in range(1, TTS_MAX_ATTEMPTS + 1):
            try:
                asyncio.run(_synthesise(text, voice, target))
                last_error = None
                break
            except Exception as exc:  # noqa: BLE001 - mapped to 502 below
                last_error = exc
                logger.warning(
                    "TTS attempt %s/%s failed (lang=%s chars=%s): %s",
                    attempt,
                    TTS_MAX_ATTEMPTS,
                    language,
                    len(text),
                    type(exc).__name__,
                )
                try:
                    if target.exists():
                        target.unlink()
                except OSError:
                    pass
                if attempt < TTS_MAX_ATTEMPTS:
                    time.sleep(1)

        if last_error is not None:
            logger.error(
                "TTS synthesis failed (lang=%s chars=%s)",
                language,
                len(text),
            )
            return _error(502, "TTS service temporarily unavailable")

        if CACHE_ENABLED:
            _prune_cache()

    logger.info(
        "tts ok lang=%s voice=%s chars=%s cache=%s ms=%s",
        language,
        voice,
        len(text),
        "hit" if cache_hit else "miss",
        int((time.monotonic() - started) * 1000),
    )
    response = send_file(
        output_file,
        mimetype="audio/mpeg",
        as_attachment=False,
        download_name="speech.mp3",
        conditional=True,
    )
    response.headers["Cache-Control"] = "public, max-age=86400"
    response.headers["X-TTS-Cache"] = "HIT" if cache_hit else "MISS"
    if not CACHE_ENABLED:

        @response.call_on_close
        def _remove_uncached() -> None:
            try:
                output_file.unlink()
            except OSError:
                pass

    return response


# --------------------------------------------------------------------------
# JSON error handlers (no HTML/stack leaks)
# --------------------------------------------------------------------------
@app.errorhandler(404)
def not_found(_err):
    return _error(404, "Not found")


@app.errorhandler(405)
def method_not_allowed(_err):
    return _error(405, "Method not allowed")


@app.errorhandler(413)
def payload_too_large(_err):
    return _error(413, "Request body too large")


@app.errorhandler(500)
def internal_error(_err):
    logger.exception("Unhandled error")
    return _error(500, "Internal server error")


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=PORT, debug=False)
