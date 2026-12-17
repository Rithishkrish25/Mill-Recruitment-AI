"""Compatibility shim.

The canonical TTS service is app.py (this file previously duplicated it,
including an unused subprocess-based helper). Existing start commands that
point at tts_server keep working by importing the app from app.py.
Prefer `gunicorn app:app` for new deployments.
"""

import os

from app import app

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 8000)), debug=False)
