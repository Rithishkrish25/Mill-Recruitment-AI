import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import type { NextFunction, Request, Response } from "express";
import { env, jwtSecret } from "../config/env.js";
import { query } from "../config/database.js";

/**
 * Auth: Node built-ins only.
 *  - Passwords: scrypt with per-user salt, stored as scrypt$saltHex$hashHex
 *  - Tokens: manual HS256 JWT (header.payload.signature, base64url)
 * Roles are an enum in code + a permission map (no roles/permissions tables);
 * this is documented in backend/README.md and API.md.
 */
export const ROLES = [
  "super_admin",
  "hr_admin",
  "hr_executive",
  "department_manager",
  "interviewer",
  "candidate",
] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS: Record<Role, string[]> = {
  super_admin: ["*"],
  hr_admin: [
    "users:read", "departments:write", "job_roles:write", "vacancies:write",
    "candidates:read", "candidates:write", "candidates:export", "candidates:import",
    "applications:read", "applications:write", "interviews:read", "interviews:write",
    "questions:read", "questions:write", "evaluations:read", "dashboard:read",
    "reports:read", "onboarding:read", "onboarding:write", "audit:read",
    "documents:read", "documents:write",
  ],
  hr_executive: [
    "departments:read", "job_roles:read", "vacancies:read", "vacancies:write",
    "candidates:read", "candidates:write", "candidates:export", "candidates:import",
    "applications:read", "applications:write", "interviews:read", "interviews:write",
    "questions:read", "questions:write", "evaluations:read", "dashboard:read",
    "reports:read", "onboarding:read", "onboarding:write",
    "documents:read", "documents:write",
  ],
  department_manager: [
    "departments:read", "job_roles:read", "vacancies:read",
    "candidates:read", "applications:read", "applications:write",
    "interviews:read", "interviews:write", "questions:read",
    "evaluations:read", "dashboard:read", "reports:read",
    "onboarding:read", "documents:read",
  ],
  interviewer: [
    "departments:read", "job_roles:read", "vacancies:read",
    "candidates:read", "applications:read",
    "interviews:read", "interviews:write", "questions:read",
    "evaluations:read", "documents:read",
  ],
  candidate: [
    "candidates:read:self", "applications:read:self", "applications:write:self",
    "interviews:read:self", "documents:read:self", "documents:write:self",
    "onboarding:read:self",
  ],
};

export const HR_ROLES: Role[] = ["super_admin", "hr_admin", "hr_executive"];
export const STAFF_ROLES: Role[] = [
  "super_admin", "hr_admin", "hr_executive", "department_manager", "interviewer",
];

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  candidateId: string | null;
  departmentId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function hasPermission(user: AuthUser | undefined, permission: string): boolean {
  if (!user) return false;
  const perms = PERMISSIONS[user.role] || [];
  return perms.includes("*") || perms.includes(permission);
}
export const isHr = (u?: AuthUser) => !!u && HR_ROLES.includes(u.role);
export const isStaff = (u?: AuthUser) => !!u && STAFF_ROLES.includes(u.role);

/* ---------------- password hashing (scrypt) ---------------- */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}
export function verifyPassword(password: string, stored: string): boolean {
  try {
    const [scheme, saltHex, hashHex] = stored.split("$");
    if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
    const expected = Buffer.from(hashHex, "hex");
    const actual = scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
    return timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

/* ---------------- HS256 JWT (manual) ---------------- */
const b64url = (buf: Buffer | string) =>
  Buffer.from(buf).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
const fromB64url = (s: string) =>
  Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

export function signJwt(user: AuthUser): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64url(
    JSON.stringify({
      sub: user.id, email: user.email, name: user.name, role: user.role,
      candidateId: user.candidateId, departmentId: user.departmentId,
      iat: now, exp: now + env.jwtExpiresHours * 3600,
    })
  );
  const sig = b64url(createHmac("sha256", jwtSecret()).update(`${header}.${payload}`).digest());
  return `${header}.${payload}.${sig}`;
}

export function verifyJwt(token: string): AuthUser | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [header, payload, sig] = parts as [string, string, string];
    const expected = b64url(
      createHmac("sha256", jwtSecret()).update(`${header}.${payload}`).digest()
    );
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const claims = JSON.parse(fromB64url(payload).toString("utf8"));
    if (!claims.sub || !ROLES.includes(claims.role)) return null;
    if (claims.exp && claims.exp < Math.floor(Date.now() / 1000)) return null;
    return {
      id: claims.sub, email: claims.email, name: claims.name, role: claims.role,
      candidateId: claims.candidateId ?? null, departmentId: claims.departmentId ?? null,
    };
  } catch {
    return null;
  }
}

/* ---------------- middleware ---------------- */
function bearer(req: Request): string | null {
  const h = req.headers.authorization || "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : null;
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = bearer(req);
  if (token) {
    const user = verifyJwt(token);
    if (user) req.user = user;
  }
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = bearer(req);
  const user = token ? verifyJwt(token) : null;
  if (!user) {
    res.status(401).json({ success: false, message: "Authentication required" });
    return;
  }
  req.user = user;
  next();
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ success: false, message: "Insufficient role" });
      return;
    }
    next();
  };
}

export function requirePermission(permission: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }
    if (!hasPermission(req.user, permission)) {
      res.status(403).json({ success: false, message: `Missing permission: ${permission}` });
      return;
    }
    next();
  };
}

/* ---------------- audit + notifications ---------------- */
export async function audit(
  req: Request | null,
  action: string,
  entity: string,
  entityId: string | null,
  details: Record<string, unknown> = {}
): Promise<void> {
  try {
    await query(
      `INSERT INTO audit_logs (user_id, user_email, role, action, entity, entity_id, details, ip)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        req?.user?.id ?? null, req?.user?.email ?? null, req?.user?.role ?? null,
        action, entity, entityId, JSON.stringify(details),
        req ? (req.ip || null) : null,
      ]
    );
  } catch (e) {
    console.error("audit log failed", e);
  }
}

export interface NotifyInput {
  userId?: string | null;
  candidateId?: string | null;
  roles?: Role[];
  type: string;
  title: string;
  message: string;
  link?: string | null;
}

/** In-app notifications, fanned out to concrete users (so read state is per-user). */
export async function notify(input: NotifyInput): Promise<void> {
  try {
    const userIds = new Set<string>();
    if (input.userId) userIds.add(input.userId);
    if (input.candidateId) {
      const r = await query(`SELECT user_id FROM candidates WHERE id=$1`, [input.candidateId]);
      if (r.rows[0]?.user_id) userIds.add(r.rows[0].user_id);
    }
    if (input.roles?.length) {
      const placeholders = input.roles.map((_, i) => `$${i + 1}`).join(",");
      const r = await query(
        `SELECT id FROM users WHERE is_active=TRUE AND role IN (${placeholders})`,
        input.roles
      );
      for (const row of r.rows) userIds.add(row.id);
    }
    for (const uid of userIds) {
      await query(
        `INSERT INTO notifications (user_id, candidate_id, type, title, message, link)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [uid, input.candidateId ?? null, input.type, input.title, input.message, input.link ?? null]
      );
    }
    if (userIds.size === 0 && input.roles?.length) {
      // No user exists for the role yet: keep a role-addressed row.
      await query(
        `INSERT INTO notifications (recipient_role, candidate_id, type, title, message, link)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [input.roles[0], input.candidateId ?? null, input.type, input.title, input.message, input.link ?? null]
      );
    }
  } catch (e) {
    console.error("notify failed", e);
  }
}
