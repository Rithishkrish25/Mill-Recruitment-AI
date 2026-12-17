/* Tolerant API client.
   - Base URL from VITE_API_URL (dev-only localhost fallback in config.ts).
   - On first use, probes GET /ai/status. If no API is configured or the
     probe fails, the app switches to the clearly-labelled demo engine.
   - Unwraps { data: ... } envelopes, preserves { data, total, page } lists.
   - Surfaces server error messages to the UI. */
import { API_BASE, FORCE_DEMO, getToken } from "./config";
import { demoRequest, DemoError } from "./demo";
import type { Rec } from "../lib/core";

export type ApiMode = "checking" | "real" | "demo";
let mode: ApiMode = "checking";
let probe: Promise<ApiMode> | null = null;
const listeners = new Set<(m: ApiMode) => void>();
export const getMode = () => mode;
export function onModeChange(fn: (m: ApiMode) => void) {
  listeners.add(fn); fn(mode);
  return () => { listeners.delete(fn); };
}
function setMode(m: ApiMode) { mode = m; listeners.forEach((fn) => fn(m)); }

export function ensureMode(): Promise<ApiMode> {
  if (mode !== "checking") return Promise.resolve(mode);
  if (probe) return probe;
  probe = (async () => {
    if (FORCE_DEMO || !API_BASE) { setMode("demo"); return mode; }
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3500);
      const res = await fetch(`${API_BASE}/ai/status`, { signal: ctrl.signal, headers: { Accept: "application/json" } });
      clearTimeout(timer);
      const type = res.headers.get("content-type") || "";
      if (res.status < 500 && (type.includes("json") || res.status === 401 || res.status === 403)) setMode("real");
      else setMode("demo");
    } catch { setMode("demo"); }
    return mode;
  })();
  return probe;
}

export class ApiError extends Error {
  status: number; extra: Rec;
  constructor(status: number, message: string, extra: Rec = {}) { super(message); this.status = status; this.extra = extra; }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function unwrap(payload: any): any {
  if (payload && typeof payload === "object" && !Array.isArray(payload) && "data" in payload) {
    if ("total" in payload || "page" in payload) return payload;
    return payload.data;
  }
  return payload;
}

async function fileToDemoBody(form: FormData): Promise<Rec> {
  const out: Rec = {};
  for (const [k, v] of form.entries()) {
    if (v instanceof File) {
      out.name = v.name; out.size = v.size; out.mime = v.type;
      if (v.type.startsWith("image/") && v.size < 1_500_000) {
        out.dataUrl = await new Promise<string>((resolve) => {
          const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => resolve("");
          r.readAsDataURL(v);
        });
      } else if (v.size < 300_000) {
        out.content = await v.text().catch(() => "");
      }
      out[k] = v.name;
    } else out[k] = v;
  }
  return out;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function request(method: string, path: string, body?: any): Promise<any> {
  const m = await ensureMode();
  if (m === "demo") {
    try {
      const demoBody = body instanceof FormData ? await fileToDemoBody(body) : body;
      return demoRequest(method, path, demoBody, getToken());
    } catch (e) {
      if (e instanceof DemoError) throw new ApiError(e.status, e.message, e.extra);
      throw e;
    }
  }
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = getToken();
  if (token && !token.startsWith("demo-token-")) headers.Authorization = `Bearer ${token}`;
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method, headers,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Could not reach the server. Check your connection and try again.");
  }
  const text = await res.text();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let payload: any;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
  if (!res.ok) {
    const msg = payload?.message || payload?.error || `Request failed (${res.status}). Please try again.`;
    throw new ApiError(res.status, typeof msg === "string" ? msg : "Request failed. Please try again.", payload || {});
  }
  return unwrap(payload);
}

export const api = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  get: (path: string): Promise<any> => request("GET", path),
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  post: (path: string, body?: any): Promise<any> => request("POST", path, body),
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  put: (path: string, body?: any): Promise<any> => request("PUT", path, body),
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  patch: (path: string, body?: any): Promise<any> => request("PATCH", path, body),
};

export async function downloadFromApi(path: string, filename: string): Promise<void> {
  const m = await ensureMode();
  if (m === "demo") throw new ApiError(0, "demo");
  const token = getToken();
  const res = await fetch(`${API_BASE}${path}`, {
    headers: token && !token.startsWith("demo-token-") ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new ApiError(res.status, `Download failed (${res.status}).`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* Preserved Round 1 service functions — same names/shapes the existing
   RoundOne page uses; responses wrapped in { data } as it expects. */
export async function getRoundOneQuestions() {
  return { data: await api.get("/round-one/questions") };
}
export async function startRoundOneSession(data: {
  fullName: string; candidateLevel?: "staff" | "workmen" | null;
}) {
  return { data: await api.post("/round-one/session", data) };
}
export async function saveRoundOneAnswer(data: {
  candidateId: string; interviewId: string; roundId: string; questionId: string;
  answerText: string; normalizedValue?: string; answerMode?: string;
}) {
  return { data: await api.post("/round-one/answers", data) };
}
export async function getRoundOneAnswers(roundId: string) {
  return { data: await api.get(`/round-one/answers/${roundId}`) };
}
export async function confirmRoundOne(data: { candidateId: string; interviewId: string; roundId: string }) {
  const result = await api.post("/round-one/confirm", data);
  return { data: result, nextRound: result?.nextRound };
}
export async function createCandidate(data: {
  candidateCode: string; fullName: string; candidateLevel?: "staff" | "workmen" | null;
}) {
  return { data: await api.post("/candidates", data) };
}
export async function updateCandidate(
  candidateId: string,
  data: {
    fullName?: string; age?: number | null; gender?: string | null; bloodGroup?: string | null;
    phone?: string | null; email?: string | null; address?: string | null; education?: string | null;
    experienceYears?: number | null; previousCompany?: string | null;
    candidateLevel?: "staff" | "workmen" | null;
  },
) {
  return { data: await api.put(`/candidates/${candidateId}`, data) };
}
export async function createInterview(data: {
  candidate_id: string; job_role_id?: string | null; domain_id?: string | null;
}) {
  return { data: await api.post("/interviews", data) };
}
export async function getInterviewRounds(interviewId: string) {
  return { data: await api.get(`/interviews/${interviewId}/rounds`) };
}
export async function uploadCandidatePhoto(candidateId: string, photo: File) {
  const formData = new FormData();
  formData.append("photo", photo);
  return { data: await api.post(`/candidates/${candidateId}/photo`, formData) };
}
