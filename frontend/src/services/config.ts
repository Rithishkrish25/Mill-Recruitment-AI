/* Environment configuration. No production URLs are hardcoded:
   - VITE_API_URL  e.g. https://api.example.com/api  (or /api for same-origin)
   - VITE_TTS_URL  e.g. https://tts.example.com/tts
   - VITE_DEMO_MODE=true forces the clearly-labelled browser demo.
   In local dev only, the API falls back to http://localhost:5000/api.
   When no API is configured/reachable in production, the app runs in
   labelled demo mode instead of pretending to be connected. */

const rawApi = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
const rawTts = (import.meta.env.VITE_TTS_URL as string | undefined)?.trim();

export const API_BASE: string | null = rawApi
  ? rawApi.replace(/\/+$/, "")
  : import.meta.env.DEV
    ? "http://localhost:5000/api"
    : null;

export const TTS_URL: string | null = rawTts ? rawTts.replace(/\/+$/, "") : null;

export const FORCE_DEMO = String(import.meta.env.VITE_DEMO_MODE ?? "").toLowerCase() === "true";

/** Resolve a backend-relative asset path (photo/document) against the API origin. */
export function assetUrl(path?: string | null): string | null {
  if (!path) return null;
  if (/^(https?:|data:|blob:)/i.test(path)) return path;
  if (!API_BASE) return path;
  try {
    const origin = new URL(API_BASE, window.location.origin).origin;
    return origin + (path.startsWith("/") ? path : "/" + path);
  } catch {
    return path;
  }
}

export const TOKEN_KEY = "mrai_token";
export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
export const setToken = (t: string | null) => {
  try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ }
};
