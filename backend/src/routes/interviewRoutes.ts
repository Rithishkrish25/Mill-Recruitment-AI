import { Router } from "express";
import pool, { query } from "../config/database.js";
import { audit, isHr, notify, requireAuth } from "../lib/auth.js";
import {
  HttpError, Where, asyncHandler, canAccessInterview, optStr, paged, pagination,
  reqStr, requireUuid,
} from "../lib/utils.js";

const router = Router();
router.use(requireAuth);

const SELECT_INTERVIEW = `
  SELECT i.*, c.candidate_code, c.full_name, c.education, c.experience_years,
         c.candidate_level, c.phone, c.email, c.age, c.gender, c.blood_group,
         c.address, c.previous_company,
         jr.name AS job_role_name, d.name AS department_name, dom.name AS domain_name,
         u.name AS interviewer_name, v.title AS vacancy_title,
         COALESCE(rc.c,0)::int AS round_count,
         COALESCE(rc.completed,0)::int AS completed_rounds
  FROM interviews i
  LEFT JOIN (SELECT interview_id, COUNT(*)::int AS c,
               COALESCE(SUM(CASE WHEN LOWER(status) IN ('completed','complete','finished') THEN 1 ELSE 0 END),0)::int AS completed
             FROM interview_rounds GROUP BY interview_id) rc ON rc.interview_id=i.id
  JOIN candidates c ON c.id=i.candidate_id
  LEFT JOIN job_roles jr ON jr.id=i.job_role_id
  LEFT JOIN departments d ON d.id=i.department_id
  LEFT JOIN domains dom ON dom.id=i.domain_id
  LEFT JOIN users u ON u.id=i.interviewer_id
  LEFT JOIN applications a ON a.id=i.application_id
  LEFT JOIN vacancies v ON v.id=a.vacancy_id`;

async function loadInterview(req: any, id: string) {
  const r = await query(`${SELECT_INTERVIEW} WHERE i.id=$1`, [id]);
  if (!r.rows.length) throw new HttpError(404, "Interview not found");
  if (!(await canAccessInterview(req.user, r.rows[0])))
    throw new HttpError(403, "You do not have access to this interview");
  return r.rows[0];
}

function scopeWhere(req: any, w: Where) {
  const user = req.user!;
  if (user.role === "candidate") w.add("i.candidate_id = ?", user.candidateId ?? "00000000-0000-0000-0000-000000000000");
  if (user.role === "department_manager") w.add("i.department_id = ?", user.departmentId);
  if (user.role === "interviewer") {
    w.addRaw(`(i.interviewer_id='${user.id}' OR i.id IN (SELECT interview_id FROM interview_assignments WHERE interviewer_id='${user.id}'))`);
  }
}

/** GET /api/interviews — role-scoped list with filters + pagination. */
router.get("/", asyncHandler(async (req, res) => {
  const w = new Where();
  scopeWhere(req, w);
  w.add("i.status = ?", optStr(req.query as any, "status"));
  w.add("i.candidate_id = ?", optStr(req.query as any, "candidateId"));
  w.add("i.department_id = ?", optStr(req.query as any, "departmentId"));
  w.add("i.application_id = ?", optStr(req.query as any, "applicationId"));
  w.add("i.interviewer_id = ?", optStr(req.query as any, "interviewerId"));
  if (req.query.from) w.add("i.scheduled_at >= ?", String(req.query.from));
  if (req.query.to) w.add("i.scheduled_at <= ?", String(req.query.to));
  if (req.query.search) w.add("(c.full_name ILIKE ? OR c.candidate_code ILIKE ?)", `%${String(req.query.search)}%`);
  const total = await query(
    `SELECT COUNT(*)::int AS c FROM interviews i JOIN candidates c ON c.id=i.candidate_id ${w.sql()}`,
    w.values
  );
  const p = pagination(req, 50);
  const r = await query(
    `${SELECT_INTERVIEW} ${w.sql()} ORDER BY i.scheduled_at DESC NULLS LAST, i.started_at DESC
     LIMIT $${w.values.length + 1} OFFSET $${w.values.length + 2}`,
    [...w.values, p.pageSize, p.offset]
  );
  paged(res, r.rows, Number(total.rows[0].c), p);
}));

router.get("/:id", asyncHandler(async (req, res) => {
  const interview = await loadInterview(req, requireUuid(req.params.id, "id"));
  res.json({ success: true, data: interview });
}));

router.get("/:id/rounds", asyncHandler(async (req, res) => {
  const interview = await loadInterview(req, requireUuid(req.params.id, "id"));
  const r = await query(
    `SELECT ir.*,
       CASE WHEN LOWER(ir.round_type)='basic information' THEN 'Basic Round'
            WHEN LOWER(ir.round_type)='technical interview' THEN 'Technical Round'
            ELSE ir.round_type END AS round_name,
       u.name AS interviewer_name
     FROM interview_rounds ir LEFT JOIN users u ON u.id=ir.interviewer_id
     WHERE ir.interview_id=$1 ORDER BY ir.round_number ASC`,
    [interview.id]
  );
  res.json({ success: true, data: r.rows });
}));

router.get("/:id/summary", asyncHandler(async (req, res) => {
  const interview = await loadInterview(req, requireUuid(req.params.id, "id"));
  const rounds = await query(
    `SELECT ir.*,
       CASE WHEN LOWER(ir.round_type)='basic information' THEN 'Basic Round'
            WHEN LOWER(ir.round_type)='technical interview' THEN 'Technical Round'
            ELSE ir.round_type END AS round_name
     FROM interview_rounds ir WHERE ir.interview_id=$1 ORDER BY ir.round_number ASC`,
    [interview.id]
  );
  const evaluations = await query(
    `SELECT * FROM interview_evaluations WHERE interview_id=$1 ORDER BY created_at DESC`, [interview.id]
  );
  res.json({
    success: true,
    data: { interview, rounds: rounds.rows, evaluations: evaluations.rows },
  });
}));

/** GET /api/interviews/:id/answers */
router.get("/:id/answers", asyncHandler(async (req, res) => {
  const interview = await loadInterview(req, requireUuid(req.params.id, "id"));
  const r = await query(
    `SELECT ca.*, q.question_text, q.response_type, q.difficulty, ir.round_number,
            ae.score, ae.max_score, ae.feedback AS evaluation_feedback
     FROM candidate_answers ca
     JOIN questions q ON q.id=ca.question_id
     JOIN interview_rounds ir ON ir.id=ca.round_id
     LEFT JOIN answer_evaluations ae ON ae.answer_id=ca.id
     WHERE ir.interview_id=$1 ORDER BY ir.round_number ASC, ca.answered_at ASC`,
    [interview.id]
  );
  const roundOne = await query(
    `SELECT roa.*, roq.question_text, roq.field_key FROM round_one_answers roa
     JOIN round_one_questions roq ON roq.id=roa.question_id
     WHERE roa.interview_id=$1 ORDER BY roq.display_order ASC`,
    [interview.id]
  );
  res.json({ success: true, data: { answers: r.rows, roundOneAnswers: roundOne.rows } });
}));

/** GET /api/interviews/:id/evaluation */
router.get("/:id/evaluation", asyncHandler(async (req, res) => {
  const interview = await loadInterview(req, requireUuid(req.params.id, "id"));
  const evals = await query(
    `SELECT * FROM interview_evaluations WHERE interview_id=$1 ORDER BY created_at DESC`, [interview.id]
  );
  const perAnswer = await query(
    `SELECT ae.*, ca.question_id, q.question_text FROM answer_evaluations ae
     JOIN candidate_answers ca ON ca.id=ae.answer_id
     JOIN questions q ON q.id=ca.question_id
     JOIN interview_rounds ir ON ir.id=ca.round_id
     WHERE ir.interview_id=$1 ORDER BY ae.evaluated_at ASC`,
    [interview.id]
  );
  res.json({ success: true, data: { evaluations: evals.rows, perAnswer: perAnswer.rows } });
}));

/**
 * POST /api/interviews — create (legacy body {candidate_id, job_role_id, domain_id}
 * and new camelCase + scheduling fields both supported). Creates Round 1 + Round 2.
 * POST /api/interviews/schedule — same, scheduling fields expected.
 */
async function createInterview(req: any, res: any) {
  const body = req.body ?? {};
  let candidateId = optStr(body, "candidateId", "candidate_id");
  const applicationId = optStr(body, "applicationId", "application_id");
  let application: any = null;
  if (applicationId) {
    requireUuid(applicationId, "applicationId");
    const a = await query(`SELECT * FROM applications WHERE id=$1`, [applicationId]);
    if (!a.rows.length) throw new HttpError(404, "Application not found");
    application = a.rows[0];
    candidateId = candidateId || application.candidate_id;
  }
  if (!candidateId) throw new HttpError(400, "candidate_id is required");
  requireUuid(candidateId, "candidateId");
  if (req.user.role === "candidate" && req.user.candidateId !== candidateId)
    throw new HttpError(403, "Candidates can create interviews only for themselves");
  if (req.user.role === "interviewer") throw new HttpError(403, "Interviewers cannot create interviews");

  const jobRoleId = optStr(body, "jobRoleId", "job_role_id") || application?.job_role_id || null;
  const departmentId = optStr(body, "departmentId", "department_id") || application?.department_id || null;
  let domainId = optStr(body, "domainId", "domain_id");
  if (!domainId && departmentId) {
    const d = await query(
      `SELECT dom.id FROM domains dom JOIN departments dep ON dep.name=dom.name WHERE dep.id=$1`,
      [departmentId]
    );
    domainId = d.rows[0]?.id ?? null;
  }
  const scheduledAt = optStr(body, "scheduledAt", "scheduled_at");
  const interviewerId = optStr(body, "interviewerId", "interviewer_id");
  const mode = optStr(body, "mode") || "in_person";
  const location = optStr(body, "location");

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const created = await client.query(
      `INSERT INTO interviews
         (candidate_id, job_role_id, domain_id, department_id, application_id, status,
          scheduled_at, interviewer_id, mode, location, notes, started_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW()) RETURNING *`,
      [candidateId, jobRoleId, domainId, departmentId, applicationId,
       scheduledAt ? "scheduled" : "pending", scheduledAt, interviewerId, mode, location,
       optStr(body, "notes")]
    );
    const interview = created.rows[0];
    const rounds = await client.query(
      `INSERT INTO interview_rounds (interview_id, round_number, round_type, status, scheduled_at, interviewer_id, mode, location)
       VALUES ($1,1,'Basic Information','pending',$2,$3,$4,$5),
              ($6,2,'Technical Interview','pending',$7,$8,$9,$10)
       RETURNING *`,
      [interview.id, scheduledAt, interviewerId, mode, location,
       interview.id, scheduledAt, interviewerId, mode, location]
    );
    if (interviewerId) {
      await client.query(
        `INSERT INTO interview_assignments (interview_id, interviewer_id, assigned_by)
         VALUES ($1,$2,$3)`,
        [interview.id, interviewerId, req.user.id]
      );
    }
    await client.query("COMMIT");
    await notify({
      candidateId, userId: interviewerId, type: "interview_scheduled",
      title: "Interview scheduled",
      message: scheduledAt
        ? `Interview scheduled at ${scheduledAt}${location ? ` (${location})` : ""}.`
        : "An interview has been created for you.",
      link: `/interviews/${interview.id}`,
    });
    await audit(req, "interview.create", "interview", interview.id, { candidateId, applicationId });
    res.status(201).json({
      success: true, message: "Interview created successfully",
      data: { ...interview, rounds: rounds.rows },
    });
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}
router.post("/", asyncHandler(createInterview));
router.post("/schedule", asyncHandler(createInterview));

/** PATCH /api/interviews/:id/status (legacy) */
router.patch("/:id/status", asyncHandler(async (req, res) => {
  const interview = await loadInterview(req, requireUuid(req.params.id, "id"));
  if (req.user!.role === "candidate") throw new HttpError(403, "Insufficient role");
  const status = reqStr(req.body ?? {}, "status");
  const r = await query(
    `UPDATE interviews SET status=$1,
       completed_at = CASE WHEN $2 THEN NOW() ELSE completed_at END,
       updated_at=NOW()
     WHERE id=$3 RETURNING *`,
    [status, ["completed","complete","finished"].includes(status.toLowerCase()), interview.id]
  );
  await audit(req, "interview.status", "interview", interview.id, { status });
  res.json({ success: true, message: "Interview status updated successfully", data: r.rows[0] });
}));

/** PATCH /api/interviews/:id/reschedule { scheduledAt, mode?, location? } */
router.patch("/:id/reschedule", asyncHandler(async (req, res) => {
  const interview = await loadInterview(req, requireUuid(req.params.id, "id"));
  if (!isHr(req.user) && req.user!.role !== "department_manager")
    throw new HttpError(403, "Insufficient role");
  const scheduledAt = reqStr(req.body ?? {}, "scheduledAt", "scheduled_at");
  const r = await query(
    `UPDATE interviews SET scheduled_at=$1, status='scheduled',
       mode=COALESCE($2, mode), location=COALESCE($3, location), updated_at=NOW()
     WHERE id=$4 RETURNING *`,
    [scheduledAt, optStr(req.body, "mode"), optStr(req.body, "location"), interview.id]
  );
  await notify({
    candidateId: interview.candidate_id, userId: interview.interviewer_id,
    type: "interview_rescheduled", title: "Interview rescheduled",
    message: `Interview rescheduled to ${scheduledAt}.`, link: `/interviews/${interview.id}`,
  });
  await audit(req, "interview.reschedule", "interview", interview.id, { scheduledAt });
  res.json({ success: true, data: r.rows[0] });
}));

/** PATCH /api/interviews/:id/cancel */
router.patch("/:id/cancel", asyncHandler(async (req, res) => {
  const interview = await loadInterview(req, requireUuid(req.params.id, "id"));
  if (!isHr(req.user) && req.user!.role !== "department_manager")
    throw new HttpError(403, "Insufficient role");
  const r = await query(
    `UPDATE interviews SET status='cancelled', updated_at=NOW() WHERE id=$1 RETURNING *`, [interview.id]
  );
  await query(
    `UPDATE interview_rounds SET status='cancelled', updated_at=NOW()
     WHERE interview_id=$1 AND status NOT IN ('completed')`, [interview.id]
  );
  await notify({
    candidateId: interview.candidate_id, userId: interview.interviewer_id,
    type: "interview_cancelled", title: "Interview cancelled",
    message: "Your interview has been cancelled. HR will contact you with next steps.",
    link: `/interviews/${interview.id}`,
  });
  await audit(req, "interview.cancel", "interview", interview.id, {});
  res.json({ success: true, data: r.rows[0] });
}));

/** POST /api/interviews/:id/assign-interviewer { interviewerId, roundId? } */
router.post("/:id/assign-interviewer", asyncHandler(async (req, res) => {
  const interview = await loadInterview(req, requireUuid(req.params.id, "id"));
  if (!isHr(req.user) && req.user!.role !== "department_manager")
    throw new HttpError(403, "Insufficient role");
  const interviewerId = requireUuid(req.body?.interviewerId ?? req.body?.interviewer_id, "interviewerId");
  const roundId = optStr(req.body ?? {}, "roundId", "round_id");
  const user = await query(`SELECT id, role FROM users WHERE id=$1 AND is_active=TRUE`, [interviewerId]);
  if (!user.rows.length) throw new HttpError(404, "Interviewer user not found");
  const existing = await query(
    `SELECT id FROM interview_assignments WHERE interview_id=$1 AND interviewer_id=$2
       AND (($3::uuid IS NULL AND round_id IS NULL) OR round_id=$3)`,
    [interview.id, interviewerId, roundId]
  );
  let assignment;
  if (existing.rows.length) {
    assignment = existing.rows[0];
  } else {
    const r = await query(
      `INSERT INTO interview_assignments (interview_id, round_id, interviewer_id, assigned_by)
       VALUES ($1,$2,$3,$4) RETURNING *`,
      [interview.id, roundId, interviewerId, req.user!.id]
    );
    assignment = r.rows[0];
  }
  await query(`UPDATE interviews SET interviewer_id=$1, updated_at=NOW() WHERE id=$2`,
    [interviewerId, interview.id]);
  if (roundId) {
    await query(`UPDATE interview_rounds SET interviewer_id=$1, updated_at=NOW() WHERE id=$2`,
      [interviewerId, roundId]);
  }
  await notify({
    userId: interviewerId, type: "interview_assigned", title: "Interview assigned to you",
    message: `You are assigned to interview ${interview.full_name}.`,
    link: `/interviews/${interview.id}`,
  });
  await audit(req, "interview.assign_interviewer", "interview", interview.id, { interviewerId, roundId });
  res.status(201).json({ success: true, data: assignment });
}));

/** PATCH /api/interviews/rounds/:roundId/status (legacy) */
router.patch("/rounds/:roundId/status", asyncHandler(async (req, res) => {
  const roundId = requireUuid(req.params.roundId, "roundId");
  const status = reqStr(req.body ?? {}, "status");
  const round = await query(`SELECT * FROM interview_rounds WHERE id=$1`, [roundId]);
  if (!round.rows.length) throw new HttpError(404, "Interview round not found");
  await loadInterview(req, round.rows[0].interview_id);
  if (req.user!.role === "candidate" && status === "completed" && round.rows[0].round_number !== 1)
    throw new HttpError(403, "Candidates cannot complete this round directly");
  const r = await query(
    `UPDATE interview_rounds SET status=$1,
       started_at = CASE WHEN $2 AND started_at IS NULL THEN NOW() ELSE started_at END,
       completed_at = CASE WHEN $3 THEN NOW() ELSE completed_at END,
       updated_at=NOW()
     WHERE id=$4 RETURNING *`,
    [status, ["in_progress","in progress","started"].includes(status.toLowerCase()),
     ["completed","complete","finished"].includes(status.toLowerCase()), roundId]
  );
  res.json({ success: true, message: "Round status updated successfully", data: r.rows[0] });
}));

export default router;
