import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { api, ensureMode, onModeChange } from "../services/api";
import type { ApiMode } from "../services/api";
import { getToken, setToken } from "../services/config";
import { g, str } from "../lib/core";
import type { Rec } from "../lib/core";

export type User = Rec & { id: string; name: string; email: string; role: string };

type AuthState = {
  mode: ApiMode;
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (name: string, email: string, password: string, phone?: string) => Promise<User>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
};

const Ctx = createContext<AuthState | null>(null);

function normalizeUser(payload: Rec): { user: User | null; token: string | null } {
  const token = str(payload, "token", "accessToken", "access_token", "jwt") || null;
  const raw = (g(payload, "user", "account") || payload) as Rec;
  if (!raw || (!raw.email && !raw.id)) return { user: null, token };
  return {
    token,
    user: {
      ...raw,
      id: str(raw, "id", "_id"),
      name: str(raw, "name", "fullName", "full_name") || "User",
      email: str(raw, "email"),
      role: str(raw, "role") || "candidate",
    },
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ApiMode>("checking");
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    await ensureMode();
    if (!getToken()) { setUser(null); setLoading(false); return; }
    try {
      const me = await api.get("/auth/me");
      const { user: u } = normalizeUser(me as Rec);
      setUser(u);
      if (!u) setToken(null);
    } catch {
      setUser(null); setToken(null);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const off = onModeChange(setMode);
    void refresh(); // eslint-disable-line react-hooks/set-state-in-effect -- initial session check
    return off;
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    const res = (await api.post("/auth/login", { email, password })) as Rec;
    const { user: u, token } = normalizeUser(res);
    if (token) setToken(token);
    if (!u) throw new Error("Signed in, but the server did not return your profile. Please try again.");
    setUser(u);
    return u;
  }, []);

  const register = useCallback(async (name: string, email: string, password: string, phone?: string) => {
    const res = (await api.post("/auth/register", { name, fullName: name, email, password, phone })) as Rec;
    const { user: u, token } = normalizeUser(res);
    if (token) setToken(token);
    if (u) { setUser(u); return u; }
    return login(email, password);
  }, [login]);

  const logout = useCallback(async () => {
    try { await api.post("/auth/logout"); } catch { /* sign out locally anyway */ }
    setToken(null); setUser(null);
  }, []);

  return <Ctx.Provider value={{ mode, user, loading, login, register, logout, refresh }}>{children}</Ctx.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
