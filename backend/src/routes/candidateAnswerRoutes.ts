import { Router } from "express";
import { query } from "../config/database.js";
import { requireAuth } from "../lib/auth.js";
import { HttpError, asyncHandler, canAccessInterview, optStr, requireUuid } from "../lib/utils.js";

const router = Router();
router.use(requireAuth);

async function assertRoundAccess(req: any, roundId: string) {
  const r = await query(
    `SELECT i.* FROM interview_rounds ir JOIN interviews i ON i.id=ir.interview_id WHERE ir.id=$1`,
    [roundId]
  );
  if (!r.rows.length) throw new HttpError(404, "Round not found");
  if (!(await canAccessInterview(req.user, r.rows[0])))
    throw new HttpError(403, "You do not have access to this interview");
  return r.rows[0];
}

router.get("/round/:roundId", asyncHandler(async (req, res) => {
  const roundId = requireUuid(req.params.roundId, "roundId");
  await assertRoundAccess(req, roundId);
  const isCandidate = req.user!.role === "candidate";
  const r = await query(
    `SELECT ca.*, q.question_text, q.max_marks, q.difficulty, q.response_type
       ${isCandidate ? "" : ", q.reference_answer, q.reference_concepts, q.correct_option"}
     FROM candidate_answers ca JOIN questions q ON q.id=ca.question_id
     WHERE ca.round_id=$1 ORDER BY ca.answered_at ASC`,
    [roundId]
  );
  res.json({ success: true, data: r.rows });
}));

router.post("/", asyncHandler(async (req, res) => {
  const roundId = requireUuid(req.body?.roundId ?? req.body?.round_id, "roundId");
  const questionId = requireUuid(req.body?.questionId ?? req.body?.question_id, "questionId");
  await assertRoundAccess(req, roundId);
  const existing = await query(
    `SELECT id FROM candidate_answers WHERE round_id=$1 AND question_id=$2`, [roundId, questionId]
  );
  const values = [
    optStr(req.body, "answerText", "answer_text"), optStr(req.body, "transcript"),
    optStr(req.body, "selectedOption", "selected_option"),
    optStr(req.body, "answerMode", "answer_mode") || "text",
  ];
  let row;
  if (existing.rows.length) {
    const r = await query(
      `UPDATE candidate_answers SET answer_text=$1, transcript=$2, selected_option=$3,
         answer_mode=$4, answered_at=NOW(), updated_at=NOW() WHERE id=$5 RETURNING *`,
      [...values, existing.rows[0].id]
    );
    row = r.rows[0];
  } else {
    const r = await query(
      `INSERT INTO candidate_answers (round_id, question_id, answer_text, transcript, selected_option, answer_mode)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [roundId, questionId, ...values]
    );
    row = r.rows[0];
  }
  res.status(201).json({ success: true, data: row });
}));

export default router;
