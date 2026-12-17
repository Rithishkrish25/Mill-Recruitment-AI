import { Router } from "express";
import { query } from "../config/database.js";
import { audit, isHr, notify, optionalAuth, requireAuth } from "../lib/auth.js";
import {
  HttpError, STAGES, Where, asyncHandler, candidateValuesFromBody, changeStage,
  findDuplicateCandidate, isUuid, nextCandidateCode, optStr, paged, pagination,
  reqStr, requireUuid,
} from "../lib/utils.js";

const router = Router();

const SELECT_APP = `
  SELECT a.*, c.full_name, c.candidate_code, c.phone, c.email, c.experience_years,
         c.education, c.candidate_photo_url,
         v.title AS vacancy_title, d.name AS department_name, jr.name AS job_role_name
  FROM applications a
  JOIN candidates c ON c.id=a.candidate_id
  LEFT JOIN vacancies v ON v.id=a.vacancy_id
  LEFT JOIN departments d ON d.id=a.department_id
  LEFT JOIN job_roles jr ON jr.id=a.job_role_id`;

/**
 * POST /api/applications/apply
 * Public (with candidate details) or authenticated candidate.
 * Body: { vacancyId, candidate: {...} } or flat candidate fields.
 * Creates/links candidate; duplicate application to same vacancy -> 409.
 */
router.post("/apply", optionalAuth, asyncHandler(async (req, res) => {
  const body = req.body ?? {};
  const vacancyId = optStr(body, "vacancyId", "vacancy_id");
  let vacancy: any = null;
  if (vacancyId) {
    requireUuid(vacancyId, "vacancyId");
    const v = await query(`SELECT * FROM vacancies WHERE id=$1`, [vacancyId]);
    if (!v.rows.length) throw new HttpError(404, "Vacancy not found");
    vacancy = v.rows[0];
    if (vacancy.status !== "published" && !isHr(req.user))
      throw new HttpError(400, "This vacancy is not open for applications");
  }

  let candidateId: string;
  if (req.user?.role === "candidate" && req.user.candidateId) {
    candidateId = req.user.candidateId;
  } else if (body.candidateId && isHr(req.user)) {
    candidateId = requireUuid(body.candidateId, "candidateId");
  } else {
    const candBody = (body.candidate ?? body) as Record<string, unknown>;
    const fullName = reqStr(candBody, "fullName", "name", "full_name");
    const values = candidateValuesFromBody(candBody);
    values.full_name = fullName;
    const phone = (values.phone as string) || null;
    const email = (values.email as string) || null;
    if (!phone && !email) throw new HttpError(400, "phone or email is required to apply");
    const dup = await findDuplicateCandidate(phone, email);
    if (dup) {
      candidateId = dup.id as string;
      // Refresh candidate details with the newly supplied ones.
      const cols = Object.keys(values).filter((c) => values[c] !== null && values[c] !== undefined);
      if (cols.length) {
        await query(
          `UPDATE candidates SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(", ")}, updated_at=NOW()
           WHERE id=$${cols.length + 1}`,
          [...cols.map((c) => values[c]), candidateId]
        );
      }
    } else {
      values.candidate_code = await nextCandidateCode();
      values.source = optStr(body, "source") || "public_apply";
      values.current_stage = "applied";
      if (vacancy?.department_id && !values.preferred_department_id)
        values.preferred_department_id = vacancy.department_id;
      const cols = Object.keys(values);
      const created = await query(
        `INSERT INTO candidates (${cols.join(", ")})
         VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
        cols.map((c) => values[c])
      );
      candidateId = created.rows[0].id;
    }
  }

  if (vacancyId) {
    const existing = await query(
      `SELECT id, stage FROM applications WHERE candidate_id=$1 AND vacancy_id=$2`,
      [candidateId, vacancyId]
    );
    if (existing.rows.length) {
      throw new HttpError(409, "You have already applied for this vacancy", {
        existingApplicationId: existing.rows[0].id, stage: existing.rows[0].stage,
      });
    }
  }

  const departmentId = vacancy?.department_id || optStr(body, "departmentId", "department_id");
  const jobRoleId = vacancy?.job_role_id || optStr(body, "jobRoleId", "job_role_id");
  const app = await query(
    `INSERT INTO applications (candidate_id, vacancy_id, department_id, job_role_id, stage, source, cover_note)
     VALUES ($1,$2,$3,$4,'applied',$5,$6) RETURNING *`,
    [candidateId, vacancyId, departmentId, jobRoleId,
     optStr(body, "source") || (req.user ? "portal" : "public_apply"),
     optStr(body, "coverNote", "cover_note")]
  );
  await query(`UPDATE candidates SET current_stage='applied', updated_at=NOW() WHERE id=$1`, [candidateId]);
  await query(
    `INSERT INTO candidate_status_history (candidate_id, application_id, from_stage, to_stage, changed_by, note)
     VALUES ($1,$2,NULL,'applied',$3,'Application submitted')`,
    [candidateId, app.rows[0].id, req.user?.id ?? null]
  );
  await notify({
    candidateId, roles: ["hr_admin", "hr_executive"], type: "application_submitted",
    title: "New application received",
    message: vacancy ? `New application for ${vacancy.title}.` : "New application received.",
    link: `/applications/${app.rows[0].id}`,
  });
  await audit(req, "application.apply", "application", app.rows[0].id, { candidateId, vacancyId });
  const full = await query(`${SELECT_APP} WHERE a.id=$1`, [app.rows[0].id]);
  res.status(201).json({ success: true, data: full.rows[0] });
}));

/** GET /api/applications/pipeline — stage counts (staff; manager scoped). */
router.get("/pipeline", requireAuth, asyncHandler(async (req, res) => {
  if (req.user!.role === "candidate") throw new HttpError(403, "Insufficient role");
  const w = new Where();
  if (req.user!.role === "department_manager") w.add("department_id = ?", req.user!.departmentId);
  w.add("department_id = ?", optStr(req.query as any, "departmentId"));
  w.add("vacancy_id = ?", optStr(req.query as any, "vacancyId"));
  const r = await query(
    `SELECT stage, COUNT(*)::int AS c FROM applications ${w.sql()} GROUP BY stage`, w.values
  );
  const counts: Record<string, number> = Object.fromEntries(STAGES.map((s) => [s, 0]));
  for (const row of r.rows) counts[row.stage] = Number(row.c);
  res.json({ success: true, data: { stages: STAGES, counts, total: Object.values(counts).reduce((a, b) => a + b, 0) } });
}));

/** GET /api/applications — list/filter/paginate, role-scoped. */
router.get("/", requireAuth, asyncHandler(async (req, res) => {
  const w = new Where();
  const user = req.user!;
  if (user.role === "candidate") w.add("a.candidate_id = ?", user.candidateId ?? "00000000-0000-0000-0000-000000000000");
  if (user.role === "department_manager") w.add("a.department_id = ?", user.departmentId);
  if (user.role === "interviewer") {
    w.addRaw(`a.id IN (SELECT application_id FROM interviews WHERE interviewer_id='${user.id}' OR id IN (SELECT interview_id FROM interview_assignments WHERE interviewer_id='${user.id}'))`);
  }
  w.add("a.stage = ?", optStr(req.query as any, "stage", "status"));
  w.add("a.department_id = ?", optStr(req.query as any, "departmentId"));
  w.add("a.vacancy_id = ?", optStr(req.query as any, "vacancyId"));
  w.add("a.candidate_id = ?", optStr(req.query as any, "candidateId"));
  w.add("a.source = ?", optStr(req.query as any, "source"));
  if (req.query.search) w.add("(c.full_name ILIKE ? OR c.candidate_code ILIKE ? OR c.phone ILIKE ?)", `%${String(req.query.search)}%`);
  // Note: search uses one placeholder repeated below via separate handling.
  const total = await query(
    `SELECT COUNT(*)::int AS c FROM applications a JOIN candidates c ON c.id=a.candidate_id ${w.sql()}`,
    w.values
  );
  const p = pagination(req, 50);
  const r = await query(
    `${SELECT_APP} ${w.sql()} ORDER BY a.applied_at DESC
     LIMIT $${w.values.length + 1} OFFSET $${w.values.length + 2}`,
    [...w.values, p.pageSize, p.offset]
  );
  paged(res, r.rows, Number(total.rows[0].c), p);
}));

async function loadApplication(req: any, id: string) {
  const r = await query(`${SELECT_APP} WHERE a.id=$1`, [id]);
  if (!r.rows.length) throw new HttpError(404, "Application not found");
  const app = r.rows[0];
  const user = req.user!;
  if (user.role === "candidate" && app.candidate_id !== user.candidateId)
    throw new HttpError(403, "You can access only your own applications");
  if (user.role === "department_manager" && app.department_id !== user.departmentId)
    throw new HttpError(403, "Managers can access only their department");
  return app;
}

router.get("/:id", requireAuth, asyncHandler(async (req, res) => {
  const app = await loadApplication(req, requireUuid(req.params.id, "id"));
  const history = await query(
    `SELECT * FROM candidate_status_history WHERE application_id=$1 ORDER BY created_at ASC`, [app.id]
  );
  const interviews = await query(
    `SELECT * FROM interviews WHERE application_id=$1 ORDER BY created_at ASC`, [app.id]
  );
  res.json({ success: true, data: { ...app, history: history.rows, interviews: interviews.rows } });
}));

/** PATCH /api/applications/:id/stage { stage, note } */
router.patch("/:id/stage", requireAuth, asyncHandler(async (req, res) => {
  if (req.user!.role === "candidate" || req.user!.role === "interviewer")
    throw new HttpError(403, "Insufficient role to change stage");
  const app = await loadApplication(req, requireUuid(req.params.id, "id"));
  const stage = reqStr(req.body ?? {}, "stage", "toStage");
  const updated = await changeStage(req, app, stage, optStr(req.body ?? {}, "note"));
  res.json({ success: true, data: updated });
}));

/** POST /api/applications — staff creates application for existing candidate. */
router.post("/", requireAuth, asyncHandler(async (req, res) => {
  if (!isHr(req.user)) throw new HttpError(403, "Insufficient role");
  const candidateId = requireUuid(req.body?.candidateId ?? req.body?.candidate_id, "candidateId");
  const vacancyId = optStr(req.body ?? {}, "vacancyId", "vacancy_id");
  let vacancy: any = null;
  if (vacancyId) {
    const v = await query(`SELECT * FROM vacancies WHERE id=$1`, [vacancyId]);
    if (!v.rows.length) throw new HttpError(404, "Vacancy not found");
    vacancy = v.rows[0];
    const existing = await query(
      `SELECT id FROM applications WHERE candidate_id=$1 AND vacancy_id=$2`, [candidateId, vacancyId]
    );
    if (existing.rows.length)
      throw new HttpError(409, "Candidate already applied for this vacancy", { existingApplicationId: existing.rows[0].id });
  }
  const app = await query(
    `INSERT INTO applications (candidate_id, vacancy_id, department_id, job_role_id, stage, source, cover_note)
     VALUES ($1,$2,$3,$4,'applied',$5,$6) RETURNING *`,
    [candidateId, vacancyId,
     vacancy?.department_id || optStr(req.body, "departmentId"),
     vacancy?.job_role_id || optStr(req.body, "jobRoleId"),
     optStr(req.body, "source") || "hr_created", optStr(req.body, "coverNote")]
  );
  await query(
    `INSERT INTO candidate_status_history (candidate_id, application_id, from_stage, to_stage, changed_by)
     VALUES ($1,$2,NULL,'applied',$3)`, [candidateId, app.rows[0].id, req.user!.id]
  );
  await audit(req, "application.create", "application", app.rows[0].id, { candidateId });
  res.status(201).json({ success: true, data: app.rows[0] });
}));

export default router;
