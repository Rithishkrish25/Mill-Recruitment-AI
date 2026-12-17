import { Router } from "express";
import { query } from "../config/database.js";
import { audit, isHr, optionalAuth, requireAuth, requireRole } from "../lib/auth.js";
import { HttpError, Where, asyncHandler, num, optStr, paged, pagination, reqStr, requireUuid } from "../lib/utils.js";

const router = Router();
const HR_WRITE = requireRole("super_admin", "hr_admin", "hr_executive");
export const VACANCY_STATUSES = ["draft", "published", "closed", "on_hold"];

const SELECT_VACANCY = `
  SELECT v.*, d.name AS department_name, jr.name AS job_role_name,
    COALESCE(ac.c,0)::int AS application_count,
    COALESCE(ac.joined,0)::int AS joined_count
  FROM vacancies v
  LEFT JOIN departments d ON d.id=v.department_id
  LEFT JOIN job_roles jr ON jr.id=v.job_role_id
  LEFT JOIN (SELECT vacancy_id, COUNT(*)::int AS c,
               COALESCE(SUM(CASE WHEN stage='joined' THEN 1 ELSE 0 END),0)::int AS joined
             FROM applications GROUP BY vacancy_id) ac ON ac.vacancy_id=v.id`;

function vacancyValues(body: Record<string, any>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const map: Record<string, string> = {
    title: "title", code: "code", description: "description",
    responsibilities: "responsibilities", requirements: "requirements",
    location: "location", employmentType: "employment_type", shift: "shift",
    qualification: "qualification", closingDate: "closing_date",
    departmentId: "department_id", jobRoleId: "job_role_id", organizationId: "organization_id",
  };
  for (const [api, col] of Object.entries(map)) {
    const raw = body[api] !== undefined ? body[api] : body[col];
    if (raw !== undefined) out[col] = optStr({ v: raw }, "v");
  }
  for (const [api, col] of Object.entries({
    openings: "openings", experienceMin: "experience_min", experienceMax: "experience_max",
    salaryMin: "salary_min", salaryMax: "salary_max",
  })) {
    const raw = body[api] !== undefined ? body[api] : body[col];
    if (raw !== undefined) out[col] = num(raw);
  }
  if (body.skills !== undefined) {
    out.skills = JSON.stringify(
      Array.isArray(body.skills) ? body.skills : String(body.skills).split(",").map((s: string) => s.trim()).filter(Boolean)
    );
  }
  if (body.status !== undefined) {
    if (!VACANCY_STATUSES.includes(body.status))
      throw new HttpError(400, `status must be one of: ${VACANCY_STATUSES.join(", ")}`);
    out.status = body.status;
  }
  return out;
}

/** GET /api/vacancies/hiring-progress — per-department progress (staff). */
router.get("/hiring-progress", requireAuth, asyncHandler(async (req, res) => {
  const w = new Where();
  if (req.user!.role === "department_manager") w.add("d.id = ?", req.user!.departmentId);
  const r = await query(
    `SELECT d.id AS department_id, d.name AS department_name,
       COALESCE(vc.c,0)::int AS open_vacancies,
       COALESCE(vc.openings,0)::int AS total_openings,
       COALESCE(ac.c,0)::int AS total_applications,
       COALESCE(ac.joined,0)::int AS joined,
       COALESCE(ac.selected_pipeline,0)::int AS selected_pipeline
     FROM departments d
     LEFT JOIN (SELECT department_id, COUNT(*)::int AS c, COALESCE(SUM(openings),0)::int AS openings
                FROM vacancies WHERE status='published' GROUP BY department_id) vc ON vc.department_id=d.id
     LEFT JOIN (SELECT department_id, COUNT(*)::int AS c,
                  COALESCE(SUM(CASE WHEN stage='joined' THEN 1 ELSE 0 END),0)::int AS joined,
                  COALESCE(SUM(CASE WHEN stage IN ('selected','offer_released','offer_accepted') THEN 1 ELSE 0 END),0)::int AS selected_pipeline
                FROM applications GROUP BY department_id) ac ON ac.department_id=d.id
     ${w.sql()} ORDER BY d.name ASC`,
    w.values
  );
  const data = r.rows.map((row: any) => ({
    ...row,
    fillRatePercent: row.total_openings
      ? Math.round((Number(row.joined) / Number(row.total_openings)) * 100) : 0,
  }));
  res.json({ success: true, data });
}));

/** GET /api/vacancies — public sees published only; staff can filter any status. */
router.get("/", optionalAuth, asyncHandler(async (req, res) => {
  const staff = isHr(req.user) || req.user?.role === "department_manager";
  const w = new Where();
  if (!staff) w.addRaw("v.status = 'published'");
  else if (req.query.status) w.add("v.status = ?", String(req.query.status));
  w.add("v.department_id = ?", optStr(req.query as any, "departmentId", "department_id"));
  w.add("v.job_role_id = ?", optStr(req.query as any, "jobRoleId", "job_role_id"));
  if (req.user?.role === "department_manager" && req.query.mine === "true")
    w.add("v.department_id = ?", req.user.departmentId);
  if (req.query.search) w.add("v.title ILIKE ?", `%${String(req.query.search)}%`);
  const total = await query(`SELECT COUNT(*)::int AS c FROM vacancies v ${w.sql()}`, w.values);
  const p = pagination(req, 50);
  const r = await query(
    `${SELECT_VACANCY} ${w.sql()} ORDER BY v.created_at DESC
     LIMIT $${w.values.length + 1} OFFSET $${w.values.length + 2}`,
    [...w.values, p.pageSize, p.offset]
  );
  paged(res, r.rows, Number(total.rows[0].c), p);
}));

router.get("/:id", optionalAuth, asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const r = await query(`${SELECT_VACANCY} WHERE v.id=$1`, [id]);
  if (!r.rows.length) throw new HttpError(404, "Vacancy not found");
  const staff = isHr(req.user) || req.user?.role === "department_manager";
  if (!staff && r.rows[0].status !== "published")
    throw new HttpError(404, "Vacancy not found");
  res.json({ success: true, data: r.rows[0] });
}));

/** GET /api/vacancies/:id/applications (staff; manager own department). */
router.get("/:id/applications", requireAuth, asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const vac = await query(`SELECT * FROM vacancies WHERE id=$1`, [id]);
  if (!vac.rows.length) throw new HttpError(404, "Vacancy not found");
  if (req.user!.role === "department_manager" && vac.rows[0].department_id !== req.user!.departmentId)
    throw new HttpError(403, "Managers can view only their own department");
  if (!isHr(req.user) && req.user!.role !== "department_manager")
    throw new HttpError(403, "Insufficient role");
  const p = pagination(req, 50);
  const total = await query(`SELECT COUNT(*)::int AS c FROM applications WHERE vacancy_id=$1`, [id]);
  const r = await query(
    `SELECT a.*, c.full_name, c.candidate_code, c.phone, c.email, c.experience_years
     FROM applications a JOIN candidates c ON c.id=a.candidate_id
     WHERE a.vacancy_id=$1 ORDER BY a.applied_at DESC LIMIT $2 OFFSET $3`,
    [id, p.pageSize, p.offset]
  );
  paged(res, r.rows, Number(total.rows[0].c), p);
}));

router.post("/", requireAuth, HR_WRITE, asyncHandler(async (req, res) => {
  const title = reqStr(req.body ?? {}, "title");
  const values = vacancyValues(req.body ?? {});
  values.title = title;
  if (!values.code) values.code = `VAC-${Date.now().toString(36).toUpperCase()}`;
  if (values.status === "published") values.published_at = new Date().toISOString();
  values.created_by = req.user!.id;
  const cols = Object.keys(values);
  const r = await query(
    `INSERT INTO vacancies (${cols.join(", ")})
     VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`,
    cols.map((c) => values[c])
  );
  await audit(req, "vacancy.create", "vacancy", r.rows[0].id, { title });
  res.status(201).json({ success: true, data: r.rows[0] });
}));

const updateVacancy = asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const values = vacancyValues(req.body ?? {});
  if (!Object.keys(values).length) throw new HttpError(400, "No updatable fields provided");
  if (values.status === "published") values.published_at = new Date().toISOString();
  const cols = Object.keys(values);
  const sets = cols.map((c, i) => `${c}=$${i + 1}`);
  const r = await query(
    `UPDATE vacancies SET ${sets.join(", ")}, updated_at=NOW() WHERE id=$${cols.length + 1} RETURNING *`,
    [...cols.map((c) => values[c]), id]
  );
  if (!r.rows.length) throw new HttpError(404, "Vacancy not found");
  await audit(req, "vacancy.update", "vacancy", id, { status: values.status });
  res.json({ success: true, data: r.rows[0] });
});
router.patch("/:id", requireAuth, HR_WRITE, updateVacancy);
router.put("/:id", requireAuth, HR_WRITE, updateVacancy);

/** PATCH /api/vacancies/:id/status { status: published|closed|draft|on_hold } */
router.patch("/:id/status", requireAuth, HR_WRITE, asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const status = reqStr(req.body ?? {}, "status");
  if (!VACANCY_STATUSES.includes(status))
    throw new HttpError(400, `status must be one of: ${VACANCY_STATUSES.join(", ")}`);
  const r = await query(
    `UPDATE vacancies SET status=$1,
       published_at = CASE WHEN $2 AND published_at IS NULL THEN NOW() ELSE published_at END,
       updated_at=NOW()
     WHERE id=$3 RETURNING *`,
    [status, status === "published", id]
  );
  if (!r.rows.length) throw new HttpError(404, "Vacancy not found");
  await audit(req, "vacancy.status", "vacancy", id, { status });
  res.json({ success: true, data: r.rows[0] });
}));

router.delete("/:id", requireAuth, HR_WRITE, asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const r = await query(
    `UPDATE vacancies SET status='closed', updated_at=NOW() WHERE id=$1 RETURNING *`, [id]
  );
  if (!r.rows.length) throw new HttpError(404, "Vacancy not found");
  await audit(req, "vacancy.close", "vacancy", id, {});
  res.json({ success: true, data: r.rows[0], message: "Vacancy closed (soft delete)" });
}));

export default router;
