import { Router } from "express";
import { query } from "../config/database.js";
import { audit, optionalAuth, requireAuth, requireRole } from "../lib/auth.js";
import { HttpError, Where, asyncHandler, bool, optStr, paged, pagination, reqStr, requireUuid } from "../lib/utils.js";

const router = Router();
const HR_WRITE = requireRole("super_admin", "hr_admin", "hr_executive");

/** GET /api/job-roles — public; ?departmentId=&search=&page=&pageSize= (legacy no-param call still returns all in data). */
router.get("/", optionalAuth, asyncHandler(async (req, res) => {
  const w = new Where();
  w.add("jr.department_id = ?", optStr(req.query as any, "departmentId", "department_id"));
  if (req.query.search) w.add("jr.name ILIKE ?", `%${String(req.query.search)}%`);
  if (req.query.includeInactive !== "true") w.addRaw("jr.is_active = TRUE");
  const total = await query(`SELECT COUNT(*)::int AS c FROM job_roles jr ${w.sql()}`, w.values);
  const p = pagination(req, 200);
  const r = await query(
    `SELECT jr.*, d.name AS department_name FROM job_roles jr
     LEFT JOIN departments d ON d.id = jr.department_id
     ${w.sql()} ORDER BY jr.created_at DESC
     LIMIT $${w.values.length + 1} OFFSET $${w.values.length + 2}`,
    [...w.values, p.pageSize, p.offset]
  );
  paged(res, r.rows, Number(total.rows[0].c), p);
}));

router.get("/:id", optionalAuth, asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const r = await query(
    `SELECT jr.*, d.name AS department_name FROM job_roles jr
     LEFT JOIN departments d ON d.id=jr.department_id WHERE jr.id=$1`, [id]
  );
  if (!r.rows.length) throw new HttpError(404, "Job role not found");
  res.json({ success: true, data: r.rows[0] });
}));

router.post("/", requireAuth, HR_WRITE, asyncHandler(async (req, res) => {
  const name = reqStr(req.body ?? {}, "name");
  const r = await query(
    `INSERT INTO job_roles (name, description, department_id, organization_id, code, level)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [name, optStr(req.body, "description"), optStr(req.body, "departmentId", "department_id"),
     optStr(req.body, "organizationId", "organization_id"), optStr(req.body, "code"),
     optStr(req.body, "level")]
  );
  await audit(req, "job_role.create", "job_role", r.rows[0].id, { name });
  res.status(201).json({ success: true, data: r.rows[0] });
}));

const update = asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const body = req.body ?? {};
  const sets: string[] = [];
  const values: unknown[] = [];
  const add = (col: string, val: unknown) => { values.push(val); sets.push(`${col}=$${values.length}`); };
  if (body.name !== undefined) add("name", reqStr(body, "name"));
  if (body.description !== undefined) add("description", optStr(body, "description"));
  if (body.departmentId !== undefined || body.department_id !== undefined)
    add("department_id", optStr(body, "departmentId", "department_id"));
  if (body.code !== undefined) add("code", optStr(body, "code"));
  if (body.level !== undefined) add("level", optStr(body, "level"));
  if (body.isActive !== undefined) add("is_active", bool(body.isActive) ?? true);
  if (!sets.length) throw new HttpError(400, "No updatable fields provided");
  values.push(id);
  const r = await query(
    `UPDATE job_roles SET ${sets.join(", ")}, updated_at=NOW() WHERE id=$${values.length} RETURNING *`, values
  );
  if (!r.rows.length) throw new HttpError(404, "Job role not found");
  await audit(req, "job_role.update", "job_role", id, {});
  res.json({ success: true, data: r.rows[0] });
});
router.patch("/:id", requireAuth, HR_WRITE, update);
router.put("/:id", requireAuth, HR_WRITE, update);

router.delete("/:id", requireAuth, HR_WRITE, asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const r = await query(
    `UPDATE job_roles SET is_active=FALSE, updated_at=NOW() WHERE id=$1 RETURNING *`, [id]
  );
  if (!r.rows.length) throw new HttpError(404, "Job role not found");
  await audit(req, "job_role.delete_soft", "job_role", id, {});
  res.json({ success: true, data: r.rows[0], message: "Job role deactivated (soft delete)" });
}));

export default router;
