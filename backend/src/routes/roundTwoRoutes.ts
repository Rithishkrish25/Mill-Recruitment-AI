import { Router } from "express";
import { query } from "../config/database.js";
import { audit, notify, requireAuth } from "../lib/auth.js";
import { HttpError, asyncHandler, canAccessInterview, changeStage, num, optStr, requireUuid } from "../lib/utils.js";
import { evaluateRound } from "../lib/evaluation.js";

/**
 * Round 2 (technical): start selects department/role/experience-appropriate
 * questions (randomized), answers are saved per question, submit runs the
 * evaluation engine and stores structured results.
 */
const router = Router();
router.use(requireAuth);

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

function sanitizeQuestion(q: any) {
  const { reference_answer, reference_concepts, correct_option, ...rest } = q;
  let options = rest.options;
  if (typeof options === "string") { try { options = JSON.parse(options); } catch { options = null; } }
  if (Array.isArray(options)) {
    options = options.map((o: any) => (typeof o === "string" ? { text: o } : { text: o.text }));
  }
  return { ...rest, options };
}

/**
 * POST /api/round-two/start
 * { applicationId? | interviewId?, departmentId?, jobRoleId?, difficulty?, count? }
 */
router.post("/start", asyncHandler(async (req, res) => {
  const body = req.body ?? {};
  let interview: any = null;
  let application: any = null;

  if (body.interviewId) {
    const r = await query(`SELECT * FROM interviews WHERE id=$1`, [requireUuid(body.interviewId, "interviewId")]);
    if (!r.rows.length) throw new HttpError(404, "Interview not found");
    interview = r.rows[0];
    if (!(await canAccessInterview(req.user!, interview)))
      throw new HttpError(403, "You do not have access to this interview");
  }
  const applicationId = optStr(body, "applicationId") || interview?.application_id;
  if (applicationId) {
    const a = await query(`SELECT * FROM applications WHERE id=$1`, [applicationId]);
    application = a.rows[0] ?? null;
  }
  if (!interview) {
    if (!application) throw new HttpError(400, "applicationId or interviewId is required");
    if (req.user!.role === "candidate" && req.user!.candidateId !== application.candidate_id)
      throw new HttpError(403, "Candidates can start Round 2 only for their own application");
    // Reuse latest interview for the application, else create one.
    const existing = await query(
      `SELECT * FROM interviews WHERE application_id=$1 ORDER BY created_at DESC LIMIT 1`, [application.id]
    );
    if (existing.rows.length) interview = existing.rows[0];
    else {
      let domainId: string | null = null;
      if (application.department_id) {
        const d = await query(
          `SELECT dom.id FROM domains dom JOIN departments dep ON dep.name=dom.name WHERE dep.id=$1`,
          [application.department_id]
        );
        domainId = d.rows[0]?.id ?? null;
      }
      const created = await query(
        `INSERT INTO interviews (candidate_id, job_role_id, domain_id, department_id, application_id, status, started_at)
         VALUES ($1,$2,$3,$4,$5,'in_progress',NOW()) RETURNING *`,
        [application.candidate_id, application.job_role_id, domainId, application.department_id, application.id]
      );
      interview = created.rows[0];
      await query(
        `INSERT INTO interview_rounds (interview_id, round_number, round_type, status, completed_at)
         VALUES ($1,1,'Basic Information','completed',NOW())`, [interview.id]
      );
    }
  }

  // Find or create Round 2.
  let roundRes = await query(
    `SELECT * FROM interview_rounds WHERE interview_id=$1 AND round_number=2`, [interview.id]
  );
  if (!roundRes.rows.length) {
    roundRes = await query(
      `INSERT INTO interview_rounds (interview_id, round_number, round_type, status, started_at)
       VALUES ($1,2,'Technical Interview','in_progress',NOW()) RETURNING *`, [interview.id]
    );
  } else if (roundRes.rows[0].status === "completed" && body.restart !== true) {
    // Already completed: return existing result instead of restarting silently.
    const evaluation = await query(
      `SELECT * FROM interview_evaluations WHERE round_id=$1 ORDER BY created_at DESC LIMIT 1`,
      [roundRes.rows[0].id]
    );
    res.json({
      success: true, alreadyCompleted: true,
      data: { interviewId: interview.id, roundId: roundRes.rows[0].id, evaluation: evaluation.rows[0] ?? null },
    });
    return;
  } else {
    await query(
      `UPDATE interview_rounds SET status='in_progress', started_at=COALESCE(started_at,NOW()), updated_at=NOW() WHERE id=$1`,
      [roundRes.rows[0].id]
    );
  }
  const round = roundRes.rows[0];

  const departmentId = optStr(body, "departmentId") || interview.department_id || application?.department_id || null;
  const jobRoleId = optStr(body, "jobRoleId") || interview.job_role_id || application?.job_role_id || null;

  // Difficulty from experience when not specified.
  let difficulty = optStr(body, "difficulty");
  if (!difficulty) {
    const cand = await query(`SELECT experience_years FROM candidates WHERE id=$1`, [interview.candidate_id]);
    const exp = Number(cand.rows[0]?.experience_years ?? 0);
    difficulty = exp < 2 ? "easy" : exp < 5 ? "medium" : "hard";
  }
  const count = Math.min(20, Math.max(1, Number(body.count) || 6));

  // Question pool: department/role match first, then general; randomized.
  const poolRes = await query(
    `SELECT * FROM questions WHERE is_active=TRUE AND is_archived=FALSE`
  );
  const scored = poolRes.rows.map((q: any) => {
    let score = 0;
    if (departmentId && q.department_id === departmentId) score += 4;
    if (jobRoleId && q.job_role_id === jobRoleId) score += 3;
    if (q.difficulty === difficulty) score += 2;
    else if (q.difficulty === "medium") score += 1;
    if (!q.department_id && !q.job_role_id) score += 1; // general question
    return { q, score };
  });
  // Keep top relevance band, shuffle inside bands for randomization.
  scored.sort((a, b) => b.score - a.score);
  const topBand = scored.filter((s) => s.score >= 4);
  const restBand = scored.filter((s) => s.score < 4);
  const selected = [...shuffle(topBand), ...shuffle(restBand)].slice(0, count).map((s) => s.q);
  if (!selected.length) throw new HttpError(400, "No active questions available for Round 2. Seed/import questions first.");

  for (let i = 0; i < selected.length; i++) {
    await query(
      `INSERT INTO interview_round_questions (round_id, question_id, display_order)
       VALUES ($1,$2,$3) ON CONFLICT (round_id, question_id) DO UPDATE SET display_order=EXCLUDED.display_order`,
      [round.id, selected[i].id, i + 1]
    );
  }
  if (application && ["applied", "application_review", "shortlisted", "round1_pending", "round1_completed"].includes(application.stage)) {
    await changeStage(req, application, "round2_pending", "Round 2 started");
  }
  await audit(req, "round_two.start", "interview", interview.id, { roundId: round.id, questionCount: selected.length, difficulty });
  res.status(201).json({
    success: true,
    data: {
      interviewId: interview.id, roundId: round.id, roundNumber: 2,
      difficulty, departmentId, jobRoleId,
      questions: selected.map(sanitizeQuestion),
    },
  });
}));

/** POST /api/round-two/answers { roundId, questionId, answerText?, transcript?, selectedOption?, answerMode? } */
router.post("/answers", asyncHandler(async (req, res) => {
  const body = req.body ?? {};
  const roundId = requireUuid(body.roundId, "roundId");
  const questionId = requireUuid(body.questionId, "questionId");
  const round = await query(
    `SELECT ir.*, i.candidate_id, i.id AS interview_id FROM interview_rounds ir
     JOIN interviews i ON i.id=ir.interview_id WHERE ir.id=$1`, [roundId]
  );
  if (!round.rows.length) throw new HttpError(404, "Round not found");
  if (req.user!.role === "candidate" && req.user!.candidateId !== round.rows[0].candidate_id)
    throw new HttpError(403, "Candidates can answer only their own interview");
  const answerText = optStr(body, "answerText", "answer_text");
  const transcript = optStr(body, "transcript");
  const selectedOption = optStr(body, "selectedOption", "selected_option");
  if (!answerText && !transcript && !selectedOption)
    throw new HttpError(400, "answerText, transcript or selectedOption is required");

  const existing = await query(
    `SELECT id FROM candidate_answers WHERE round_id=$1 AND question_id=$2`, [roundId, questionId]
  );
  let row;
  if (existing.rows.length) {
    const r = await query(
      `UPDATE candidate_answers SET answer_text=$1, transcript=$2, selected_option=$3,
         answer_mode=$4, answered_at=NOW(), updated_at=NOW() WHERE id=$5 RETURNING *`,
      [answerText, transcript, selectedOption, optStr(body, "answerMode") || (transcript ? "voice" : "text"), existing.rows[0].id]
    );
    row = r.rows[0];
  } else {
    const r = await query(
      `INSERT INTO candidate_answers (round_id, question_id, answer_text, transcript, selected_option, answer_mode)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [roundId, questionId, answerText, transcript, selectedOption,
       optStr(body, "answerMode") || (transcript ? "voice" : "text")]
    );
    row = r.rows[0];
  }
  const progress = await query(
    `SELECT
       (SELECT COUNT(*)::int FROM interview_round_questions WHERE round_id=$1) AS total_questions,
       (SELECT COUNT(*)::int FROM candidate_answers WHERE round_id=$1) AS answered_questions`,
    [roundId]
  );
  res.status(201).json({
    success: true, data: row,
    progress: {
      totalQuestions: Number(progress.rows[0].total_questions),
      answeredQuestions: Number(progress.rows[0].answered_questions),
    },
  });
}));

/** POST /api/round-two/submit { roundId } — evaluate + complete + stage update. */
router.post("/submit", asyncHandler(async (req, res) => {
  const roundId = requireUuid(req.body?.roundId, "roundId");
  const roundRes = await query(
    `SELECT ir.*, i.candidate_id, i.application_id, i.id AS interview_id
     FROM interview_rounds ir JOIN interviews i ON i.id=ir.interview_id WHERE ir.id=$1`, [roundId]
  );
  if (!roundRes.rows.length) throw new HttpError(404, "Round not found");
  const round = roundRes.rows[0];
  if (req.user!.role === "candidate" && req.user!.candidateId !== round.candidate_id)
    throw new HttpError(403, "Candidates can submit only their own interview");
  const answerCount = await query(
    `SELECT COUNT(*)::int AS c FROM candidate_answers WHERE round_id=$1`, [roundId]
  );
  if (!Number(answerCount.rows[0].c)) throw new HttpError(400, "No answers submitted for this round");

  const { evaluation, perAnswer, method } = await evaluateRound(roundId, req.user!.id);
  await query(
    `UPDATE interview_rounds SET status='completed', completed_at=NOW(), updated_at=NOW() WHERE id=$1`, [roundId]
  );
  await query(
    `UPDATE interviews SET status='completed', completed_at=NOW(), updated_at=NOW() WHERE id=$1`, [round.interview_id]
  );
  if (round.application_id) {
    const app = await query(`SELECT * FROM applications WHERE id=$1`, [round.application_id]);
    if (app.rows.length && !["selected", "rejected", "joined"].includes(app.rows[0].stage)) {
      await changeStage(req, app.rows[0], "round2_completed", `Round 2 evaluated (${method})`);
    }
  }
  await notify({
    candidateId: round.candidate_id, roles: ["hr_admin", "hr_executive"],
    type: "round2_completed", title: "Round 2 evaluation ready",
    message: `Round 2 completed. Overall score ${evaluation.overall_score}/100 (${method}). HR decision pending.`,
    link: `/interviews/${round.interview_id}`,
  });
  await audit(req, "round_two.submit", "interview", round.interview_id,
    { roundId, method, overallScore: evaluation.overall_score });
  res.json({ success: true, data: { evaluation, perAnswer, method } });
}));

/** GET /api/round-two/result/:roundId (or ?roundId=) */
const resultHandler = asyncHandler(async (req, res) => {
  const roundId = requireUuid(req.params.roundId ?? req.query.roundId, "roundId");
  const roundRes = await query(
    `SELECT ir.*, i.candidate_id, i.id AS interview_id FROM interview_rounds ir
     JOIN interviews i ON i.id=ir.interview_id WHERE ir.id=$1`, [roundId]
  );
  if (!roundRes.rows.length) throw new HttpError(404, "Round not found");
  if (req.user!.role === "candidate" && req.user!.candidateId !== roundRes.rows[0].candidate_id)
    throw new HttpError(403, "Candidates can view only their own result");
  const evaluation = await query(
    `SELECT * FROM interview_evaluations WHERE round_id=$1 ORDER BY created_at DESC LIMIT 1`, [roundId]
  );
  const perAnswer = await query(
    `SELECT ae.*, ca.question_id, ca.answer_text, ca.selected_option, q.question_text, q.response_type
     FROM candidate_answers ca
     JOIN questions q ON q.id=ca.question_id
     LEFT JOIN answer_evaluations ae ON ae.answer_id=ca.id
     WHERE ca.round_id=$1 ORDER BY ca.answered_at ASC`, [roundId]
  );
  res.json({
    success: true,
    data: {
      interviewId: roundRes.rows[0].interview_id, roundId,
      roundStatus: roundRes.rows[0].status,
      evaluation: evaluation.rows[0] ?? null, perAnswer: perAnswer.rows,
    },
  });
});
router.get("/result/:roundId", resultHandler);
router.get("/result", resultHandler);

export default router;
