import { Router } from "express";
import { query } from "../config/database.js";
import { audit, optionalAuth, requireAuth, requireRole } from "../lib/auth.js";
import { HttpError, asyncHandler, bool, optStr, reqStr, requireUuid } from "../lib/utils.js";

const router = Router();
const HR_WRITE = requireRole("super_admin", "hr_admin", "hr_executive");

const SELECT_DEPT = `
  SELECT d.*, u.name AS manager_name,
    COALESCE(vc.c,0)::int AS open_vacancies,
    COALESCE(ac.c,0)::int AS total_applications,
    COALESCE(rc.c,0)::int AS job_role_count
  FROM departments d
  LEFT JOIN users u ON u.id=d.manager_id
  LEFT JOIN (SELECT department_id, COUNT(*)::int AS c FROM vacancies WHERE status='published' GROUP BY department_id) vc ON vc.department_id=d.id
  LEFT JOIN (SELECT department_id, COUNT(*)::int AS c FROM applications GROUP BY department_id) ac ON ac.department_id=d.id
  LEFT JOIN (SELECT department_id, COUNT(*)::int AS c FROM job_roles WHERE is_active=TRUE GROUP BY department_id) rc ON rc.department_id=d.id`;

/** GET /api/departments — public list (active only unless staff asks all). */
router.get("/", optionalAuth, asyncHandler(async (req, res) => {
  const includeInactive = req.query.includeInactive === "true" && !!req.user;
  const r = await query(
    `${SELECT_DEPT} ${includeInactive ? "" : "WHERE d.is_active=TRUE"} ORDER BY d.name ASC`
  );
  res.json({ success: true, data: r.rows, total: r.rows.length });
}));

router.get("/:id", optionalAuth, asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const r = await query(`${SELECT_DEPT} WHERE d.id=$1`, [id]);
  if (!r.rows.length) throw new HttpError(404, "Department not found");
  res.json({ success: true, data: r.rows[0] });
}));

/** GET /api/departments/:id/hiring-progress */
router.get("/:id/hiring-progress", requireAuth, asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const dept = await query(`SELECT * FROM departments WHERE id=$1`, [id]);
  if (!dept.rows.length) throw new HttpError(404, "Department not found");
  if (req.user!.role === "department_manager" && req.user!.departmentId !== id)
    throw new HttpError(403, "Managers can view only their own department");
  const vac = await query(
    `SELECT status, COUNT(*)::int AS vacancies, COALESCE(SUM(openings),0)::int AS openings
     FROM vacancies WHERE department_id=$1 GROUP BY status`, [id]
  );
  const stages = await query(
    `SELECT stage, COUNT(*)::int AS c FROM applications WHERE department_id=$1 GROUP BY stage`, [id]
  );
  const joined = stages.rows.find((s: any) => s.stage === "joined")?.c ?? 0;
  const totalOpenings = vac.rows
    .filter((v: any) => v.status === "published")
    .reduce((s: number, v: any) => s + Number(v.openings), 0);
  res.json({
    success: true,
    data: {
      department: dept.rows[0],
      vacanciesByStatus: vac.rows,
      applicationsByStage: Object.fromEntries(stages.rows.map((s: any) => [s.stage, s.c])),
      totalOpenings,
      joined: Number(joined),
      fillRatePercent: totalOpenings ? Math.round((Number(joined) / totalOpenings) * 100) : 0,
    },
  });
}));

router.post("/", requireAuth, HR_WRITE, asyncHandler(async (req, res) => {
  const name = reqStr(req.body ?? {}, "name");
  const r = await query(
    `INSERT INTO departments (name, code, description, organization_id, manager_id)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [name, optStr(req.body, "code"), optStr(req.body, "description"),
     optStr(req.body, "organizationId", "organization_id"), optStr(req.body, "managerId", "manager_id")]
  );
  // Keep legacy domains mirror in sync.
  await query(`INSERT INTO domains (name, description) VALUES ($1,$2)
               ON CONFLICT (name) DO UPDATE SET is_active=TRUE`,
    [name, optStr(req.body, "description")]);
  await audit(req, "department.create", "department", r.rows[0].id, { name });
  res.status(201).json({ success: true, data: r.rows[0] });
}));

router.patch("/:id", requireAuth, HR_WRITE, asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const body = req.body ?? {};
  const sets: string[] = [];
  const values: unknown[] = [];
  const add = (col: string, val: unknown) => { values.push(val); sets.push(`${col}=$${values.length}`); };
  if (body.name !== undefined) add("name", reqStr(body, "name"));
  if (body.code !== undefined) add("code", optStr(body, "code"));
  if (body.description !== undefined) add("description", optStr(body, "description"));
  if (body.managerId !== undefined || body.manager_id !== undefined)
    add("manager_id", optStr(body, "managerId", "manager_id"));
  if (body.isActive !== undefined) add("is_active", bool(body.isActive) ?? true);
  if (!sets.length) throw new HttpError(400, "No updatable fields provided");
  values.push(id);
  const r = await query(
    `UPDATE departments SET ${sets.join(", ")}, updated_at=NOW() WHERE id=$${values.length} RETURNING *`, values
  );
  if (!r.rows.length) throw new HttpError(404, "Department not found");
  if (body.isActive !== undefined) {
    await query(`UPDATE domains SET is_active=$1 WHERE name=$2`, [bool(body.isActive) ?? true, r.rows[0].name]);
  }
  // Assigning a manager also scopes that user to the department.
  if (r.rows[0].manager_id) {
    await query(`UPDATE users SET department_id=$1 WHERE id=$2`, [id, r.rows[0].manager_id]);
  }
  await audit(req, "department.update", "department", id, {});
  res.json({ success: true, data: r.rows[0] });
}));

/** PATCH /api/departments/:id/disable */
router.patch("/:id/disable", requireAuth, HR_WRITE, asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const r = await query(
    `UPDATE departments SET is_active=FALSE, updated_at=NOW() WHERE id=$1 RETURNING *`, [id]
  );
  if (!r.rows.length) throw new HttpError(404, "Department not found");
  await query(`UPDATE domains SET is_active=FALSE WHERE name=$1`, [r.rows[0].name]);
  await audit(req, "department.disable", "department", id, {});
  res.json({ success: true, data: r.rows[0] });
}));

/** PATCH /api/departments/:id/manager { managerId } */
router.patch("/:id/manager", requireAuth, requireRole("super_admin", "hr_admin"),
  asyncHandler(async (req, res) => {
    const id = requireUuid(req.params.id, "id");
    const managerId = optStr(req.body ?? {}, "managerId", "manager_id");
    if (managerId) requireUuid(managerId, "managerId");
    const r = await query(
      `UPDATE departments SET manager_id=$1, updated_at=NOW() WHERE id=$2 RETURNING *`, [managerId, id]
    );
    if (!r.rows.length) throw new HttpError(404, "Department not found");
    if (managerId) await query(`UPDATE users SET department_id=$1 WHERE id=$2`, [id, managerId]);
    await audit(req, "department.assign_manager", "department", id, { managerId });
    res.json({ success: true, data: r.rows[0] });
  }));

router.delete("/:id", requireAuth, requireRole("super_admin", "hr_admin"),
  asyncHandler(async (req, res) => {
    const id = requireUuid(req.params.id, "id");
    // Soft delete only: departments are referenced by history.
    const r = await query(
      `UPDATE departments SET is_active=FALSE, updated_at=NOW() WHERE id=$1 RETURNING *`, [id]
    );
    if (!r.rows.length) throw new HttpError(404, "Department not found");
    await audit(req, "department.delete_soft", "department", id, {});
    res.json({ success: true, data: r.rows[0], message: "Department disabled (soft delete)" });
  }));

export default router;
