import { Router } from "express";
import { query } from "../config/database.js";
import { audit, isHr, notify, requireAuth } from "../lib/auth.js";
import { HttpError, Where, asyncHandler, optStr, paged, pagination, requireUuid } from "../lib/utils.js";

const router = Router();
router.use(requireAuth);

export const DEFAULT_CHECKLIST = [
  { key: "documents", label: "Documents verified", done: false },
  { key: "medical", label: "Medical fitness", done: false },
  { key: "bank", label: "Bank account / payroll", done: false },
  { key: "pf_esi", label: "PF / ESI registration", done: false },
  { key: "id_card", label: "ID card issued", done: false },
  { key: "uniform_ppe", label: "Uniform / PPE issued", done: false },
  { key: "induction", label: "Safety induction", done: false },
  { key: "department_intro", label: "Department introduction", done: false },
];
const STATUSES = ["pending", "in_progress", "documents_pending", "ready_to_join", "joined", "dropped"];

const SELECT_ONB = `
  SELECT o.*, c.full_name, c.candidate_code, c.phone, c.email,
         d.name AS department_name, jr.name AS job_role_name
  FROM onboarding_records o
  JOIN candidates c ON c.id=o.candidate_id
  LEFT JOIN departments d ON d.id=o.department_id
  LEFT JOIN job_roles jr ON jr.id=o.job_role_id`;

function scope(req: any, w: Where) {
  if (req.user.role === "candidate") w.add("o.candidate_id = ?", req.user.candidateId ?? "00000000-0000-0000-0000-000000000000");
  if (req.user.role === "department_manager") w.add("o.department_id = ?", req.user.departmentId);
}

router.get("/", asyncHandler(async (req, res) => {
  const w = new Where();
  scope(req, w);
  w.add("o.status = ?", optStr(req.query as any, "status"));
  w.add("o.department_id = ?", optStr(req.query as any, "departmentId"));
  w.add("o.candidate_id = ?", optStr(req.query as any, "candidateId"));
  const total = await query(`SELECT COUNT(*)::int AS c FROM onboarding_records o ${w.sql()}`, w.values);
  const p = pagination(req, 50);
  const r = await query(
    `${SELECT_ONB} ${w.sql()} ORDER BY o.created_at DESC
     LIMIT $${w.values.length + 1} OFFSET $${w.values.length + 2}`,
    [...w.values, p.pageSize, p.offset]
  );
  paged(res, r.rows, Number(total.rows[0].c), p);
}));

async function loadOnboarding(req: any, id: string) {
  const r = await query(`${SELECT_ONB} WHERE o.id=$1`, [id]);
  if (!r.rows.length) throw new HttpError(404, "Onboarding record not found");
  const row = r.rows[0];
  if (req.user.role === "candidate" && row.candidate_id !== req.user.candidateId)
    throw new HttpError(403, "You can view only your own onboarding");
  if (req.user.role === "department_manager" && row.department_id !== req.user.departmentId)
    throw new HttpError(403, "Managers can view only their department");
  return row;
}

router.get("/:id", asyncHandler(async (req, res) => {
  const row = await loadOnboarding(req, requireUuid(req.params.id, "id"));
  res.json({ success: true, data: row });
}));

/**
 * POST /api/onboarding — create directly or from a selected application:
 * { applicationId } or { candidateId, departmentId?, jobRoleId?, joiningDate? }
 */
router.post("/", asyncHandler(async (req, res) => {
  if (!isHr(req.user)) throw new HttpError(403, "Insufficient role");
  const body = req.body ?? {};
  let candidateId = optStr(body, "candidateId");
  let departmentId = optStr(body, "departmentId");
  let jobRoleId = optStr(body, "jobRoleId");
  const applicationId = optStr(body, "applicationId");
  if (applicationId) {
    const a = await query(`SELECT * FROM applications WHERE id=$1`, [requireUuid(applicationId, "applicationId")]);
    if (!a.rows.length) throw new HttpError(404, "Application not found");
    candidateId = candidateId || a.rows[0].candidate_id;
    departmentId = departmentId || a.rows[0].department_id;
    jobRoleId = jobRoleId || a.rows[0].job_role_id;
    const existing = await query(`SELECT * FROM onboarding_records WHERE application_id=$1`, [applicationId]);
    if (existing.rows.length) {
      res.json({ success: true, data: existing.rows[0], alreadyExists: true });
      return;
    }
  }
  if (!candidateId) throw new HttpError(400, "candidateId or applicationId is required");
  requireUuid(candidateId, "candidateId");
  const r = await query(
    `INSERT INTO onboarding_records
       (candidate_id, application_id, department_id, job_role_id, joining_date, status, checklist, notes, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [candidateId, applicationId, departmentId, jobRoleId,
     optStr(body, "joiningDate"), optStr(body, "status") || "pending",
     JSON.stringify(Array.isArray(body.checklist) ? body.checklist : DEFAULT_CHECKLIST),
     optStr(body, "notes"), req.user!.id]
  );
  await notify({
    candidateId, type: "onboarding_started", title: "Onboarding started",
    message: "Your onboarding process has started. Please complete the checklist items with HR.",
    link: `/onboarding/${r.rows[0].id}`,
  });
  await audit(req, "onboarding.create", "onboarding_record", r.rows[0].id, { candidateId, applicationId });
  res.status(201).json({ success: true, data: r.rows[0] });
}));

/** PATCH /api/onboarding/:id — status / joiningDate / notes / full checklist. */
router.patch("/:id", asyncHandler(async (req, res) => {
  if (!isHr(req.user) && req.user!.role !== "department_manager")
    throw new HttpError(403, "Insufficient role");
  const row = await loadOnboarding(req, requireUuid(req.params.id, "id"));
  const body = req.body ?? {};
  const sets: string[] = [];
  const values: unknown[] = [];
  const add = (col: string, val: unknown) => { values.push(val); sets.push(`${col}=$${values.length}`); };
  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status))
      throw new HttpError(400, `status must be one of: ${STATUSES.join(", ")}`);
    add("status", body.status);
  }
  if (body.joiningDate !== undefined) add("joining_date", optStr(body, "joiningDate"));
  if (body.notes !== undefined) add("notes", optStr(body, "notes"));
  if (body.checklist !== undefined) {
    if (!Array.isArray(body.checklist)) throw new HttpError(400, "checklist must be an array");
    add("checklist", JSON.stringify(body.checklist));
  }
  if (!sets.length) throw new HttpError(400, "No updatable fields provided");
  values.push(row.id);
  const r = await query(
    `UPDATE onboarding_records SET ${sets.join(", ")}, updated_at=NOW()
     WHERE id=$${values.length} RETURNING *`, values
  );
  await audit(req, "onboarding.update", "onboarding_record", row.id, { status: body.status });
  res.json({ success: true, data: r.rows[0] });
}));

/** PATCH /api/onboarding/:id/checklist/:key { done } */
router.patch("/:id/checklist/:key", asyncHandler(async (req, res) => {
  if (!isHr(req.user) && req.user!.role !== "department_manager")
    throw new HttpError(403, "Insufficient role");
  const row = await loadOnboarding(req, requireUuid(req.params.id, "id"));
  const key = String(req.params.key);
  const done = req.body?.done === true;
  let checklist: any[] = row.checklist;
  if (typeof checklist === "string") { try { checklist = JSON.parse(checklist); } catch { checklist = []; } }
  if (!Array.isArray(checklist) || !checklist.length) checklist = [...DEFAULT_CHECKLIST];
  const item = checklist.find((i) => i.key === key);
  if (!item) throw new HttpError(404, `Checklist item '${key}' not found`);
  item.done = done;
  item.updatedAt = new Date().toISOString();
  item.updatedBy = req.user!.id;
  const allDone = checklist.every((i) => i.done);
  const r = await query(
    `UPDATE onboarding_records SET checklist=$1,
       status = CASE WHEN $2 THEN 'ready_to_join' ELSE status END, updated_at=NOW()
     WHERE id=$3 RETURNING *`,
    [JSON.stringify(checklist), allDone, row.id]
  );
  await audit(req, "onboarding.checklist", "onboarding_record", row.id, { key, done });
  res.json({ success: true, data: r.rows[0] });
}));

router.delete("/:id", asyncHandler(async (req, res) => {
  if (!isHr(req.user)) throw new HttpError(403, "Insufficient role");
  const row = await loadOnboarding(req, requireUuid(req.params.id, "id"));
  const r = await query(
    `UPDATE onboarding_records SET status='dropped', updated_at=NOW() WHERE id=$1 RETURNING *`, [row.id]
  );
  await audit(req, "onboarding.drop", "onboarding_record", row.id, {});
  res.json({ success: true, data: r.rows[0], message: "Onboarding marked dropped (soft delete)" });
}));

export default router;
