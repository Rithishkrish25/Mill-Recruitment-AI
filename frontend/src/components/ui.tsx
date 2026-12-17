/* eslint-disable react-refresh/only-export-components -- shared UI helpers live with components */
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { HR_ROLES, initials, roleLabel, stageLabel } from "../lib/core";

// Remote textile photography (same tested URLs as the v2 demo). Local copies
// live in frontend/public/images/ for a future self-hosted deploy; remote URLs
// keep the GitHub snapshot push text-only and the branch rendering images.
export const IMAGES = {
  hero: "https://fumaofabric.com/wp-content/uploads/2026/02/jacquard-looms-running-production-in-mo-1024x683.png",
  loom: "https://jobnavi-i.jp/imgdata/3225_8247687855d301e294282c.jpg",
  roving: "https://nitinspinners.com/wp-content/uploads/2024/08/roving-transport-system-scaled-1.jpg",
  spinning: "https://www.indiantextilemagazine.in/wp-content/uploads/2025/05/Sanathan-Textiles1-Cotton-Yarns-1024x683.jpg",
  yarnClose: "https://www.hj.cn/pic/2026-02/09/13cacd68-2f52-4545-b1dd-7819969e847e.jpg",
  yarnCones: "https://www.indoasiatex.com/wp-content/uploads/2021/04/1-min-1.jpg",
};

export function Brand({ light = false }: { light?: boolean }) {
  return (
    <Link to="/" className={`brand${light ? " light" : ""}`} aria-label="Mill Recruitment AI home">
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 64 64"><path d="M10 46V18l12 16 10-13 10 13 12-16v28" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </span>
      <span className="brand-text">Mill Recruitment <em>AI</em><small>Hiring for textile mills</small></span>
    </Link>
  );
}

export function DemoBanner() {
  const { mode } = useAuth();
  if (mode !== "demo") return null;
  return (
    <div className="demo-banner" role="status">
      <strong>Demo mode</strong> — backend not connected. Data is sample data stored only in this browser.
    </div>
  );
}

export function PublicShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const [menu, setMenu] = useState(false);
  const navigate = useNavigate();
  const isHr = user && HR_ROLES.includes(user.role);
  return (
    <div className="app">
      <DemoBanner />
      <header className="topbar">
        <Brand />
        <nav className={menu ? "nav open" : "nav"} aria-label="Main">
          <NavLink to="/" end onClick={() => setMenu(false)}>Home</NavLink>
          <NavLink to="/jobs" onClick={() => setMenu(false)}>Jobs</NavLink>
          <NavLink to="/round-one" onClick={() => setMenu(false)}>AI Interview · நேர்காணல்</NavLink>
          {isHr && <NavLink to="/admin" onClick={() => setMenu(false)}>HR Dashboard</NavLink>}
          {user && !isHr && <NavLink to="/candidate" onClick={() => setMenu(false)}>My Application</NavLink>}
          {user ? (
            <>
              <span className="nav-user">{user.name.split(" ")[0]} · {roleLabel(user.role)}</span>
              <button className="btn ghost small" onClick={async () => { await logout(); navigate("/"); }}>Sign out</button>
            </>
          ) : (
            <NavLink to="/login" onClick={() => setMenu(false)}>Sign in</NavLink>
          )}
          <Link className="nav-cta" to="/jobs" onClick={() => setMenu(false)}>Apply now</Link>
        </nav>
        <button className="burger" aria-label="Toggle menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? "✕" : "☰"}</button>
      </header>
      {children}
      <footer className="footer">
        <div className="footer-grid">
          <div>
            <p className="footer-brand">Mill Recruitment <em>AI</em></p>
            <p>AI-assisted hiring built for textile mills — Tamil voice interviews, honest candidate matching and a pipeline HR can actually read.</p>
            <p className="demo-note">Generic product demo. Not affiliated with any specific mill. AI scores are recommendations; HR makes every final decision.</p>
          </div>
          <div><h4>Candidates</h4><Link to="/jobs">Open roles</Link><Link to="/apply">Apply</Link><Link to="/round-one">Round 1 interview</Link><Link to="/round-two">Round 2 interview</Link></div>
          <div><h4>HR team</h4><Link to="/admin">Dashboard</Link><Link to="/admin/candidates">Candidates</Link><Link to="/admin/pipeline">Pipeline</Link><Link to="/admin/questions">Question bank</Link></div>
          <div><h4>Account</h4><Link to="/login">Sign in</Link><Link to="/register">Create account</Link><Link to="/candidate">My application</Link></div>
        </div>
        <p className="footer-base">© {new Date().getFullYear()} Mill Recruitment AI. Candidate data is used only for recruitment.</p>
      </footer>
    </div>
  );
}

const ADMIN_NAV: [string, string][] = [
  ["/admin", "Dashboard"], ["/admin/candidates", "Candidates"], ["/admin/pipeline", "Pipeline"],
  ["/admin/vacancies", "Vacancies"], ["/admin/departments", "Departments"], ["/admin/interviews", "Interviews"],
  ["/admin/questions", "Question Bank"], ["/admin/reports", "Reports"], ["/admin/onboarding", "Onboarding"],
  ["/admin/notifications", "Notifications"], ["/admin/users", "Users & Audit"], ["/admin/settings", "Settings"],
];

export function AdminShell({ title, sub, actions, children }: { title: string; sub?: string; actions?: ReactNode; children: ReactNode }) {
  const { user, logout, mode } = useAuth();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  return (
    <div className="admin-layout">
      <aside className={open ? "sidebar open" : "sidebar"}>
        <Brand light />
        <nav aria-label="Admin">
          {ADMIN_NAV.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === "/admin"} onClick={() => setOpen(false)}>{label}</NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <Link to="/">← Public site</Link>
          <p>{user?.name}<br /><span>{roleLabel(user?.role || "")}{mode === "demo" ? " · demo" : ""}</span></p>
          <button className="btn outline-light small full" onClick={async () => { await logout(); navigate("/login"); }}>Sign out</button>
        </div>
      </aside>
      {open && <button className="scrim" aria-label="Close menu" onClick={() => setOpen(false)} />}
      <main className="admin-main">
        <DemoBanner />
        <div className="admin-topbar">
          <button className="burger" aria-label="Toggle admin menu" onClick={() => setOpen(!open)}>☰</button>
          <div className="admin-title"><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
          <div className="admin-actions">{actions}</div>
        </div>
        {children}
      </main>
    </div>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return <div className="state-box" role="status"><span className="spinner" aria-hidden="true" /><p>{label}</p></div>;
}
export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="state-box error" role="alert">
      <h3>Something went wrong</h3><p>{message}</p>
      {onRetry && <button className="btn small" onClick={onRetry}>Try again</button>}
    </div>
  );
}
export function Empty({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return <div className="empty"><h3>{title}</h3>{text && <p className="muted">{text}</p>}{action}</div>;
}

export function useToast() {
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);
  const node = toast ? <div className={`toast ${toast.kind}`} role="status">{toast.text}</div> : null;
  return { toast: node, ok: (text: string) => setToast({ kind: "ok", text }), err: (text: string) => setToast({ kind: "err", text }) };
}

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-overlay" role="presentation" onClick={onClose}>
      <div className={`modal${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2>{title}</h2><button className="icon-btn" aria-label="Close" onClick={onClose}>✕</button></div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, error, children, hint }: { label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && !error && <small className="muted">{hint}</small>}
      {error && <small className="err">{error}</small>}
    </label>
  );
}

export function Badge({ value }: { value: string }) {
  const v = (value || "").toLowerCase();
  const tone = ["joined", "selected", "offer_accepted", "published", "active", "completed", "recommended"].some((k) => v.includes(k)) ? "good"
    : ["rejected", "cancelled", "closed", "inactive", "disabled"].some((k) => v.includes(k)) ? "bad"
    : ["hold", "draft", "pending", "review", "scheduled"].some((k) => v.includes(k)) ? "warn" : "info";
  return <span className={`badge ${tone}`}>{stageLabel(value)}</span>;
}

export function Avatar({ name, photo }: { name: string; photo?: string | null }) {
  return photo
    ? <img className="avatar-img" src={photo} alt="" />
    : <span className="avatar" aria-hidden="true">{initials(name)}</span>;
}

export function Score({ value }: { value?: number | null }) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return <span className="muted">—</span>;
  const s = Math.round(Number(value));
  return <span className={`score ${s >= 75 ? "high" : s >= 55 ? "mid" : "low"}`}>{s}</span>;
}

export function Bar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return <div className="bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>;
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return <p className="muted small">{total} record{total === 1 ? "" : "s"}</p>;
  return (
    <div className="pagination">
      <span className="muted small">{total} records · page {page} of {pages}</span>
      <button className="btn ghost small" disabled={page <= 1} onClick={() => onPage(page - 1)}>← Prev</button>
      <button className="btn ghost small" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next →</button>
    </div>
  );
}

/** Lightweight column chart (inline SVG, no chart library). */
export function ColumnChart({ data, height = 150 }: { data: { label: string; count: number }[]; height?: number }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  const w = Math.max(320, data.length * 44);
  return (
    <div className="chart-scroll">
      <svg viewBox={`0 0 ${w} ${height + 34}`} className="chart" role="img" aria-label="Bar chart">
        {data.map((d, i) => {
          const bh = Math.max(2, (d.count / max) * height);
          const x = i * 44 + 8;
          return (
            <g key={i}>
              <rect x={x} y={height - bh} width={28} height={bh} rx={5} className="chart-bar" />
              <text x={x + 14} y={height - bh - 6} textAnchor="middle" className="chart-val">{d.count}</text>
              <text x={x + 14} y={height + 18} textAnchor="middle" className="chart-lab">{d.label}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function Donut({ data }: { data: { label: string; count: number }[] }) {
  const total = data.reduce((n, d) => n + d.count, 0) || 1;
  const colors = ["#0E5751", "#C47A3A", "#7FA8A0", "#E0A15F", "#3E4B47", "#B9CFC9"];
  const stops = data.map((d, i) => {
    const before = data.slice(0, i).reduce((n, x) => n + x.count, 0);
    const from = (before / total) * 360;
    const to = ((before + d.count) / total) * 360;
    return `${colors[i % colors.length]} ${from}deg ${to}deg`;
  }).join(", ");
  return (
    <div className="donut-wrap">
      <div className="donut" style={{ background: `conic-gradient(${stops})` }} role="img" aria-label="Distribution chart">
        <span>{total}</span>
      </div>
      <ul className="legend">
        {data.map((d, i) => (
          <li key={d.label}><i style={{ background: colors[i % colors.length] }} />{d.label}<strong>{d.count}</strong></li>
        ))}
      </ul>
    </div>
  );
}
