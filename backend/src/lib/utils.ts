import type { NextFunction, Request, Response } from "express";
import { query } from "../config/database.js";
import { audit, isHr, notify, type AuthUser } from "./auth.js";

export class HttpError extends Error {
  status: number;
  extra: Record<string, unknown>;
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ success: false, message: err.message, ...err.extra });
    return;
  }
  const e = err as { code?: string; message?: string; name?: string };
  if (e?.name === "MulterError") {
    res.status(400).json({ success: false, message: e.message || "Upload error" });
    return;
  }
  if (e?.code === "23505") {
    res.status(409).json({ success: false, message: "Duplicate value: a record with this unique field already exists" });
    return;
  }
  if (e?.code === "23503") {
    res.status(400).json({ success: false, message: "Referenced record does not exist" });
    return;
  }
  if (e?.code === "22P02") {
    res.status(400).json({ success: false, message: "Invalid id format" });
    return;
  }
  console.error("Unhandled error:", err);
  res.status(500).json({ success: false, message: "Internal server error" });
}

/* ---------------- validation helpers ---------------- */
export const isUuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export function requireUuid(v: unknown, field: string): string {
  if (!isUuid(v)) throw new HttpError(400, `${field} must be a valid id`);
  return v;
}
export function str(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
}
export function reqStr(body: Record<string, unknown>, field: string, ...aliases: string[]): string {
  for (const f of [field, ...aliases]) {
    const v = str(body[f]);
    if (v) return v;
  }
  throw new HttpError(400, `${field} is required`);
}
export function optStr(body: Record<string, unknown>, field: string, ...aliases: string[]): string | null {
  for (const f of [field, ...aliases]) {
    if (body[f] !== undefined) return str(body[f]);
  }
  return null;
}
export function num(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
export function bool(v: unknown): boolean | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v === "boolean") return v;
  return ["true", "1", "yes", "y"].includes(String(v).toLowerCase());
}
export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
export const normalizePhone = (v: string | null) =>
  v ? v.replace(/[^\d]/g, "").replace(/^91(?=\d{10}$)/, "") : null;
export const normalizeEmail = (v: string | null) => (v ? v.trim().toLowerCase() : null);

export interface Pagination { page: number; pageSize: number; offset: number }
export function pagination(req: Request, defaultSize = 20, maxSize = 200): Pagination {
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(maxSize, Math.max(1, Number(req.query.pageSize) || defaultSize));
  return { page, pageSize, offset: (page - 1) * pageSize };
}
export function paged(res: Response, data: unknown[], total: number, p: Pagination): void {
  res.json({ success: true, data, total, page: p.page, pageSize: p.pageSize });
}

/** Build a WHERE clause from [condition, value] pairs (value undefined = skip). */
export class Where {
  parts: string[] = [];
  values: unknown[] = [];
  add(condition: string, value?: unknown): this {
    if (value === undefined || value === null || value === "") return this;
    this.values.push(value);
    this.parts.push(condition.split("?").join(`$${this.values.length}`));
    return this;
  }
  addRaw(condition: string): this {
    this.parts.push(condition);
    return this;
  }
  sql(): string {
    return this.parts.length ? `WHERE ${this.parts.join(" AND ")}` : "";
  }
  param(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

/* ---------------- candidate field mapping ---------------- */
/** API (camelCase) -> DB column, with coercion kind. Whitelist for insert/update. */
export const CANDIDATE_FIELDS: Record<string, { col: string; kind: "str" | "num" | "bool" | "json" | "date" }> = {
  fullName: { col: "full_name", kind: "str" },
  age: { col: "age", kind: "num" },
  gender: { col: "gender", kind: "str" },
  bloodGroup: { col: "blood_group", kind: "str" },
  phone: { col: "phone", kind: "str" },
  email: { col: "email", kind: "str" },
  address: { col: "address", kind: "str" },
  education: { col: "education", kind: "str" },
  qualification: { col: "qualification", kind: "str" },
  experienceYears: { col: "experience_years", kind: "num" },
  previousCompany: { col: "previous_company", kind: "str" },
  previousDesignation: { col: "previous_designation", kind: "str" },
  candidateLevel: { col: "candidate_level", kind: "str" },
  dob: { col: "dob", kind: "date" },
  district: { col: "district", kind: "str" },
  state: { col: "state", kind: "str" },
  pinCode: { col: "pin_code", kind: "str" },
  skills: { col: "skills", kind: "json" },
  preferredDepartmentId: { col: "preferred_department_id", kind: "str" },
  expectedSalary: { col: "expected_salary", kind: "num" },
  noticePeriod: { col: "notice_period", kind: "str" },
  noticePeriodDays: { col: "notice_period_days", kind: "num" },
  availability: { col: "availability", kind: "str" },
  emergencyContactName: { col: "emergency_contact_name", kind: "str" },
  emergencyContactPhone: { col: "emergency_contact_phone", kind: "str" },
  languages: { col: "languages", kind: "json" },
  shiftWillingness: { col: "shift_willingness", kind: "str" },
  relocationWilling: { col: "relocation_willing", kind: "bool" },
  consentDataProcessing: { col: "consent_data_processing", kind: "bool" },
  consentDocuments: { col: "consent_documents", kind: "bool" },
  status: { col: "status", kind: "str" },
  source: { col: "source", kind: "str" },
};

export function candidateValuesFromBody(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [api, def] of Object.entries(CANDIDATE_FIELDS)) {
    const raw = body[api] !== undefined ? body[api] : body[def.col];
    if (raw === undefined) continue;
    if (def.kind === "num") out[def.col] = num(raw);
    else if (def.kind === "bool") out[def.col] = bool(raw);
    else if (def.kind === "json")
      out[def.col] = JSON.stringify(
        Array.isArray(raw) ? raw : typeof raw === "string" && raw ? raw.split(",").map((s) => s.trim()).filter(Boolean) : []
      );
    else if (def.kind === "date") out[def.col] = str(raw);
    else out[def.col] = str(raw);
  }
  if (out.phone) out.phone = normalizePhone(out.phone as string);
  if (out.email) out.email = normalizeEmail(out.email as string);
  return out;
}

export async function nextCandidateCode(): Promise<string> {
  const r = await query(`SELECT COUNT(*)::int AS c FROM candidates`);
  const base = Number(r.rows[0].c) + 1;
  for (let i = 0; i < 1000; i++) {
    const code = `CAND-${String(base + i).padStart(5, "0")}`;
    const exists = await query(`SELECT id FROM candidates WHERE candidate_code=$1`, [code]);
    if (!exists.rows.length) return code;
  }
  return `CAND-${Date.now()}`;
}

/**
 * Duplicate detection (app-level, because legacy data may already contain
 * duplicate phone/email so a DB unique index could fail to build).
 */
export async function findDuplicateCandidate(
  phone: string | null,
  email: string | null,
  excludeId?: string
): Promise<Record<string, unknown> | null> {
  const p = normalizePhone(phone);
  const e = normalizeEmail(email);
  if (!p && !e) return null;
  const r = await query(
    `SELECT id, candidate_code, full_name, phone, email FROM candidates
     WHERE (($1::text IS NOT NULL AND phone=$1) OR ($2::text IS NOT NULL AND lower(email)=$2))
       AND ($3::uuid IS NULL OR id <> $3)
     ORDER BY created_at ASC LIMIT 1`,
    [p, e, excludeId ?? null]
  );
  return r.rows[0] ?? null;
}

/* ---------------- pipeline stages ---------------- */
export const STAGES = [
  "applied", "application_review", "shortlisted", "round1_pending", "round1_completed",
  "round2_pending", "round2_completed", "hr_review", "selected", "rejected",
  "on_hold", "offer_released", "offer_accepted", "joined",
] as const;
export type Stage = (typeof STAGES)[number];

export async function changeStage(
  req: Request | null,
  application: Record<string, any>,
  toStage: string,
  note?: string | null
): Promise<Record<string, any>> {
  if (!STAGES.includes(toStage as Stage)) {
    throw new HttpError(400, `stage must be one of: ${STAGES.join(", ")}`);
  }
  const fromStage = application.stage as string;
  const updated = await query(
    `UPDATE applications SET stage=$1, updated_at=NOW() WHERE id=$2 RETURNING *`,
    [toStage, application.id]
  );
  await query(
    `UPDATE candidates SET current_stage=$1, updated_at=NOW() WHERE id=$2`,
    [toStage, application.candidate_id]
  );
  await query(
    `INSERT INTO candidate_status_history (candidate_id, application_id, from_stage, to_stage, changed_by, note)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [application.candidate_id, application.id, fromStage, toStage, req?.user?.id ?? null, note ?? null]
  );
  await notify({
    candidateId: application.candidate_id,
    roles: ["hr_admin", "hr_executive"],
    type: "stage_change",
    title: "Application stage updated",
    message: `Application moved from ${fromStage} to ${toStage}.`,
    link: `/applications/${application.id}`,
  });
  await audit(req, "application.stage_change", "application", application.id, { fromStage, toStage });
  return updated.rows[0];
}

/* ---------------- access scoping ---------------- */
export async function canAccessCandidate(user: AuthUser, candidateId: string): Promise<boolean> {
  if (isHr(user)) return true;
  if (user.role === "candidate") return user.candidateId === candidateId;
  if (user.role === "department_manager") {
    if (!user.departmentId) return false;
    const r = await query(
      `SELECT 1 FROM candidates c WHERE c.id=$1 AND (
         c.preferred_department_id=$2
         OR c.id IN (SELECT candidate_id FROM applications WHERE department_id=$2)
       )`,
      [candidateId, user.departmentId]
    );
    return r.rows.length > 0;
  }
  if (user.role === "interviewer") {
    const r = await query(
      `SELECT 1 FROM interviews i WHERE i.candidate_id=$1 AND (
         i.interviewer_id=$2
         OR i.id IN (SELECT interview_id FROM interview_assignments WHERE interviewer_id=$2)
       )`,
      [candidateId, user.id]
    );
    return r.rows.length > 0;
  }
  return false;
}

export async function assertCandidateAccess(req: Request, candidateId: string): Promise<void> {
  if (!req.user || !(await canAccessCandidate(req.user, candidateId))) {
    throw new HttpError(403, "You do not have access to this candidate");
  }
}

export async function canAccessInterview(
  user: AuthUser,
  interview: Record<string, any>
): Promise<boolean> {
  if (isHr(user)) return true;
  if (user.role === "candidate") return user.candidateId === interview.candidate_id;
  if (user.role === "department_manager") {
    return !!user.departmentId && interview.department_id === user.departmentId;
  }
  if (user.role === "interviewer") {
    if (interview.interviewer_id === user.id) return true;
    const r = await query(
      `SELECT 1 FROM interview_assignments WHERE interview_id=$1 AND interviewer_id=$2`,
      [interview.id, user.id]
    );
    return r.rows.length > 0;
  }
  return false;
}
