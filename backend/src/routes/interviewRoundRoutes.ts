import { Router } from "express";
import { query } from "../config/database.js";
import { requireAuth } from "../lib/auth.js";
import { HttpError, asyncHandler, canAccessInterview, optStr, reqStr, requireUuid } from "../lib/utils.js";

const router = Router();
router.use(requireAuth);

async function loadRoundInterview(req: any, roundId: string) {
  const r = await query(
    `SELECT ir.*, i.candidate_id, i.department_id, i.interviewer_id AS interview_interviewer_id
     FROM interview_rounds ir JOIN interviews i ON i.id=ir.interview_id WHERE ir.id=$1`, [roundId]
  );
  if (!r.rows.length) throw new HttpError(404, "Interview round not found");
  const interview = { id: r.rows[0].interview_id, candidate_id: r.rows[0].candidate_id,
    department_id: r.rows[0].department_id, interviewer_id: r.rows[0].interview_interviewer_id };
  if (!(await canAccessInterview(req.user, interview)))
    throw new HttpError(403, "You do not have access to this interview");
  return r.rows[0];
}

router.get("/interview/:interviewId", asyncHandler(async (req, res) => {
  const interviewId = requireUuid(req.params.interviewId, "interviewId");
  const interview = await query(`SELECT * FROM interviews WHERE id=$1`, [interviewId]);
  if (!interview.rows.length) throw new HttpError(404, "Interview not found");
  if (!(await canAccessInterview(req.user!, interview.rows[0])))
    throw new HttpError(403, "You do not have access to this interview");
  const r = await query(
    `SELECT * FROM interview_rounds WHERE interview_id=$1 ORDER BY round_number ASC`, [interviewId]
  );
  res.json({ success: true, data: r.rows });
}));

router.post("/", asyncHandler(async (req, res) => {
  if (req.user!.role === "candidate") throw new HttpError(403, "Insufficient role");
  const interviewId = requireUuid(req.body?.interviewId ?? req.body?.interview_id, "interviewId");
  const roundNumber = Number(req.body?.roundNumber ?? req.body?.round_number);
  const roundType = reqStr(req.body ?? {}, "roundType", "round_type");
  if (!roundNumber) throw new HttpError(400, "roundNumber is required");
  const interview = await query(`SELECT * FROM interviews WHERE id=$1`, [interviewId]);
  if (!interview.rows.length) throw new HttpError(404, "Interview not found");
  if (!(await canAccessInterview(req.user!, interview.rows[0])))
    throw new HttpError(403, "You do not have access to this interview");
  const r = await query(
    `INSERT INTO interview_rounds (interview_id, round_number, round_type, status, scheduled_at, interviewer_id, mode, location)
     VALUES ($1,$2,$3,'pending',$4,$5,$6,$7) RETURNING *`,
    [interviewId, roundNumber, roundType, optStr(req.body, "scheduledAt"),
     optStr(req.body, "interviewerId"), optStr(req.body, "mode"), optStr(req.body, "location")]
  );
  res.status(201).json({ success: true, data: r.rows[0] });
}));

router.patch("/:id/start", asyncHandler(async (req, res) => {
  const round = await loadRoundInterview(req, requireUuid(req.params.id, "id"));
  const r = await query(
    `UPDATE interview_rounds SET status='in_progress', started_at=NOW(), updated_at=NOW()
     WHERE id=$1 RETURNING *`, [round.id]
  );
  res.json({ success: true, data: r.rows[0] });
}));

router.patch("/:id/complete", asyncHandler(async (req, res) => {
  const round = await loadRoundInterview(req, requireUuid(req.params.id, "id"));
  if (req.user!.role === "candidate" && round.round_number !== 1)
    throw new HttpError(403, "Candidates cannot complete this round directly; use Round 2 submit");
  const r = await query(
    `UPDATE interview_rounds SET status='completed', completed_at=NOW(), updated_at=NOW()
     WHERE id=$1 RETURNING *`, [round.id]
  );
  res.json({ success: true, data: r.rows[0] });
}));

export default router;
