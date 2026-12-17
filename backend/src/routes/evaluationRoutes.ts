import { Router } from "express";
import { query } from "../config/database.js";
import { audit, requireAuth, requireRole } from "../lib/auth.js";
import { HttpError, asyncHandler, num, optStr, requireUuid } from "../lib/utils.js";
import { evaluateRound } from "../lib/evaluation.js";

const router = Router();
router.use(requireAuth);

router.get("/answer/:answerId", asyncHandler(async (req, res) => {
  const answerId = requireUuid(req.params.answerId, "answerId");
  const r = await query(
    `SELECT ae.*, i.candidate_id FROM answer_evaluations ae
     JOIN candidate_answers ca ON ca.id=ae.answer_id
     JOIN interview_rounds ir ON ir.id=ca.round_id
     JOIN interviews i ON i.id=ir.interview_id
     WHERE ae.answer_id=$1`, [answerId]
  );
  if (!r.rows.length) throw new HttpError(404, "Evaluation not found");
  if (req.user!.role === "candidate" && req.user!.candidateId !== r.rows[0].candidate_id)
    throw new HttpError(403, "You can view only your own evaluation");
  const { candidate_id, ...data } = r.rows[0];
  res.json({ success: true, data });
}));

/** POST /api/evaluations — manual/staff evaluation for one answer (legacy). */
router.post("/", requireRole("super_admin", "hr_admin", "hr_executive", "department_manager", "interviewer"),
  asyncHandler(async (req, res) => {
    const answerId = requireUuid(req.body?.answerId ?? req.body?.answer_id, "answerId");
    const score = num(req.body?.score);
    const maxScore = num(req.body?.maxScore ?? req.body?.max_score);
    if (score === null || !maxScore) throw new HttpError(400, "answerId, score and maxScore are required");
    const r = await query(
      `INSERT INTO answer_evaluations
         (answer_id, score, max_score, matched_concepts, missing_concepts, feedback, evaluated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (answer_id) DO UPDATE SET score=EXCLUDED.score, max_score=EXCLUDED.max_score,
         matched_concepts=EXCLUDED.matched_concepts, missing_concepts=EXCLUDED.missing_concepts,
         feedback=EXCLUDED.feedback, evaluated_by=EXCLUDED.evaluated_by, evaluated_at=NOW()
       RETURNING *`,
      [answerId, score, maxScore,
       JSON.stringify(req.body?.matchedConcepts ?? []),
       JSON.stringify(req.body?.missingConcepts ?? []),
       optStr(req.body, "feedback"), optStr(req.body, "evaluatedBy") || "manual"]
    );
    await audit(req, "evaluation.manual", "answer_evaluation", r.rows[0].id, { answerId, score });
    res.status(201).json({ success: true, data: r.rows[0] });
  }));

/** POST /api/evaluations/round/:roundId — run evaluation engine for a round (staff). */
router.post("/round/:roundId",
  requireRole("super_admin", "hr_admin", "hr_executive", "department_manager", "interviewer"),
  asyncHandler(async (req, res) => {
    const roundId = requireUuid(req.params.roundId, "roundId");
    const { evaluation, perAnswer, method } = await evaluateRound(roundId, req.user!.id);
    await audit(req, "evaluation.run", "interview_evaluation", evaluation.id, { roundId, method });
    res.json({ success: true, data: { evaluation, perAnswer, method } });
  }));

export default router;
