import { Router } from "express";
import { randomBytes, randomUUID } from "crypto";
import pool, { query } from "../config/database.js";
import { audit, hashPassword, notify, optionalAuth, requireAuth, signJwt } from "../lib/auth.js";
import { HttpError, asyncHandler, changeStage, nextCandidateCode, optStr, requireUuid, str } from "../lib/utils.js";

/**
 * Round 1 (basic information) — legacy flow preserved:
 * questions -> answers (never auto-completes) -> confirm.
 * Confirm now also syncs answers onto the candidate record and moves the
 * linked application to round1_completed.
 * Auth: questions are public; answers/confirm require login (candidate own
 * data, or staff). This replaces the previously unauthenticated writes.
 */
const router = Router();

router.get("/questions", optionalAuth, asyncHandler(async (_req, res) => {
  const r = await query(
    `SELECT * FROM round_one_questions WHERE is_active=TRUE ORDER BY display_order ASC`
  );
  res.json({ success: true, data: r.rows });
}));

router.get("/questions/:order", optionalAuth, asyncHandler(async (req, res) => {
  const order = Number(req.params.order);
  if (!Number.isInteger(order) || order < 1) throw new HttpError(400, "Invalid question order");
  const r = await query(
    `SELECT * FROM round_one_questions WHERE display_order=$1 AND is_active=TRUE`, [order]
  );
  if (!r.rows.length) throw new HttpError(404, "Round 1 question not found");
  res.json({ success: true, data: r.rows[0] });
}));

/**
 * POST /api/round-one/session — start a Round 1 interview.
 * The public portal invites candidates to start Round 1 without an account,
 * so a guest gets a candidate record + interview + rounds and a scoped
 * candidate token (random unusable password; the account exists only to
 * authorise this candidate's own Round 1 writes). Logged-in candidates reuse
 * their linked candidate record; staff create a fresh candidate record.
 * Full names are stored exactly as given, spaces included
 * (e.g. "Bala Murugan" is never split or truncated).
 */
router.post("/session", optionalAuth, asyncHandler(async (req, res) => {
  const body = req.body ?? {};
  const fullName = (str(body.fullName ?? body.full_name ?? body.name) ?? "").replace(/\s+/g, " ").trim();
  if (fullName.length < 2) throw new HttpError(400, "fullName is required");
  const level = body.candidateLevel === "staff" ? "staff" : "workmen";
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    let candidate: any;
    let token: string | null = null;
    let guest = false;
    if (req.user?.role === "candidate" && req.user.candidateId) {
      const r = await client.query(
        `UPDATE candidates SET full_name=$1, candidate_level=$2, updated_at=NOW()
         WHERE id=$3 RETURNING *`,
        [fullName, level, req.user.candidateId]
      );
      if (!r.rows.length) throw new HttpError(404, "Candidate record not found");
      candidate = r.rows[0];
    } else {
      const code = await nextCandidateCode();
      const r = await client.query(
        `INSERT INTO candidates
           (candidate_code, full_name, candidate_level, source, current_stage, status)
         VALUES ($1,$2,$3,'round_one','round1_pending','active') RETURNING *`,
        [code, fullName, level]
      );
      candidate = r.rows[0];
      if (!req.user) {
        guest = true;
        const email = `guest-${randomUUID()}@round-one.local`;
        const u = await client.query(
          `INSERT INTO users (name, email, password_hash, role, candidate_id)
           VALUES ($1,$2,$3,'candidate',$4) RETURNING *`,
          [fullName, email, hashPassword(randomBytes(32).toString("hex")), candidate.id]
        );
        await client.query(`UPDATE candidates SET user_id=$1 WHERE id=$2`, [u.rows[0].id, candidate.id]);
        token = signJwt({
          id: u.rows[0].id, email, name: fullName, role: "candidate",
          candidateId: candidate.id, departmentId: null,
        });
      }
    }
    const interview = (await client.query(
      `INSERT INTO interviews (candidate_id, status, mode, started_at)
       VALUES ($1,'in_progress','voice',NOW()) RETURNING *`,
      [candidate.id]
    )).rows[0];
    const rounds = (await client.query(
      `INSERT INTO interview_rounds (interview_id, round_number, round_type, status, started_at)
       VALUES ($1,1,'Basic Information','in_progress',NOW()),
              ($2,2,'Technical Interview','pending',NULL)
       RETURNING *`,
      [interview.id, interview.id]
    )).rows;
    await client.query("COMMIT");
    const roundOne = rounds.find((r: any) => r.round_number === 1);
    const roundTwo = rounds.find((r: any) => r.round_number === 2);
    await audit(req, "round_one.session", "candidate", candidate.id, { guest, interviewId: interview.id });
    res.status(201).json({
      success: true,
      data: {
        candidateId: candidate.id, candidateCode: candidate.candidate_code,
        fullName: candidate.full_name, interviewId: interview.id,
        roundId: roundOne!.id, roundTwoId: roundTwo?.id ?? null, token, guest,
      },
    });
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}));

function assertOwnCandidate(req: any, candidateId: string) {
  if (req.user.role === "candidate" && req.user.candidateId !== candidateId)
    throw new HttpError(403, "Candidates can submit only their own Round 1 answers");
}

router.post("/answers", requireAuth, asyncHandler(async (req, res) => {
  const { candidateId, interviewId, roundId, questionId } = req.body ?? {};
  if (!candidateId || !interviewId || !roundId || !questionId) {
    throw new HttpError(400, "candidateId, interviewId, roundId and questionId are required");
  }
  assertOwnCandidate(req, candidateId);
  const r = await query(
    `INSERT INTO round_one_answers
       (candidate_id, interview_id, round_id, question_id, answer_text, normalized_value, answer_mode)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (round_id, question_id) DO UPDATE SET
       answer_text=EXCLUDED.answer_text, normalized_value=EXCLUDED.normalized_value,
       answer_mode=EXCLUDED.answer_mode, answered_at=NOW()
     RETURNING *`,
    [candidateId, interviewId, roundId, questionId,
     optStr(req.body, "answerText"), optStr(req.body, "normalizedValue"),
     optStr(req.body, "answerMode") || "text"]
  );
  const progress = await query(
    `SELECT
       (SELECT COUNT(*)::int FROM round_one_questions WHERE is_active=TRUE) AS total_questions,
       (SELECT COUNT(*)::int FROM round_one_answers WHERE round_id=$1) AS answered_questions`,
    [roundId]
  );
  res.status(201).json({
    success: true, data: r.rows[0], roundCompleted: false,
    progress: {
      totalQuestions: Number(progress.rows[0].total_questions),
      answeredQuestions: Number(progress.rows[0].answered_questions),
    },
  });
}));

router.get("/answers/:roundId", requireAuth, asyncHandler(async (req, res) => {
  const roundId = requireUuid(req.params.roundId, "roundId");
  const round = await query(
    `SELECT i.candidate_id FROM interview_rounds ir JOIN interviews i ON i.id=ir.interview_id WHERE ir.id=$1`,
    [roundId]
  );
  if (!round.rows.length) throw new HttpError(404, "Round not found");
  assertOwnCandidate(req, round.rows[0].candidate_id);
  const r = await query(
    `SELECT roa.*, roq.field_key, roq.question_text, roq.question_text_tamil, roq.display_order
     FROM round_one_answers roa JOIN round_one_questions roq ON roq.id=roa.question_id
     WHERE roa.round_id=$1 ORDER BY roq.display_order ASC`,
    [roundId]
  );
  res.json({ success: true, data: r.rows });
}));

const FIELD_TO_COLUMN: Record<string, string> = {
  full_name: "full_name", age: "age", gender: "gender", blood_group: "blood_group",
  phone: "phone", email: "email", address: "address", education: "education",
  experience_years: "experience_years", previous_company: "previous_company",
};

router.post("/confirm", requireAuth, asyncHandler(async (req, res) => {
  const { candidateId, interviewId, roundId } = req.body ?? {};
  if (!candidateId || !interviewId || !roundId) {
    throw new HttpError(400, "candidateId, interviewId and roundId are required");
  }
  assertOwnCandidate(req, candidateId);
  const client = await pool.connect();
  let application: any = null;
  let roundTwoId: string | null = null;
  try {
    await client.query("BEGIN");
    const roundRes = await client.query(
      `SELECT * FROM interview_rounds WHERE id=$1 AND interview_id=$2 AND round_number=1 FOR UPDATE`,
      [roundId, interviewId]
    );
    if (!roundRes.rows.length) throw new HttpError(404, "Round 1 not found");

    const required = await client.query(
      `SELECT COUNT(*)::int AS total_required, COUNT(roa.id)::int AS answered_required
       FROM round_one_questions roq
       LEFT JOIN round_one_answers roa ON roa.question_id=roq.id AND roa.round_id=$1
       WHERE roq.is_active=TRUE AND roq.is_required=TRUE`,
      [roundId]
    );
    const totalRequired = Number(required.rows[0].total_required);
    const answeredRequired = Number(required.rows[0].answered_required);
    if (answeredRequired < totalRequired) {
      throw new HttpError(400, "Please complete all required Round 1 details before confirmation.", {
        progress: { totalRequired, answeredRequired },
      });
    }

    // Sync answers onto the candidate record.
    const answers = await client.query(
      `SELECT roq.field_key, roa.answer_text, roa.normalized_value
       FROM round_one_answers roa JOIN round_one_questions roq ON roq.id=roa.question_id
       WHERE roa.round_id=$1`,
      [roundId]
    );
    const updates: Record<string, unknown> = {};
    for (const a of answers.rows) {
      const col = FIELD_TO_COLUMN[a.field_key];
      const value = a.normalized_value || a.answer_text;
      if (col && value) updates[col] = col === "age" || col === "experience_years" ? Number(value) || null : value;
      if (a.field_key === "education" && value) updates.qualification = value;
    }
    const cols = Object.keys(updates).filter((c) => updates[c] !== null && updates[c] !== "");
    if (cols.length) {
      await client.query(
        `UPDATE candidates SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(", ")}, updated_at=NOW()
         WHERE id=$${cols.length + 1}`,
        [...cols.map((c) => updates[c]), candidateId]
      );
    }

    await client.query(
      `UPDATE interview_rounds SET status='completed', completed_at=NOW(), updated_at=NOW() WHERE id=$1`,
      [roundId]
    );
    const roundTwo = await client.query(
      `SELECT id FROM interview_rounds WHERE interview_id=$1 AND round_number=2 LIMIT 1`, [interviewId]
    );
    if (roundTwo.rows.length) {
      roundTwoId = roundTwo.rows[0].id;
      await client.query(
        `UPDATE interview_rounds SET status='in_progress',
           started_at=COALESCE(started_at, NOW()), updated_at=NOW() WHERE id=$1`,
        [roundTwoId]
      );
    }
    const interview = await client.query(
      `UPDATE interviews SET status='in_progress', updated_at=NOW() WHERE id=$1 RETURNING *`, [interviewId]
    );
    if (interview.rows[0]?.application_id) {
      const app = await client.query(`SELECT * FROM applications WHERE id=$1`,
        [interview.rows[0].application_id]);
      application = app.rows[0] ?? null;
    }
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }

  if (application && !["selected", "rejected", "joined", "offer_released", "offer_accepted"].includes(application.stage)) {
    await changeStage(req, application, "round1_completed", "Round 1 confirmed");
  }
  await notify({
    candidateId, roles: ["hr_admin", "hr_executive"], type: "round1_completed",
    title: "Round 1 completed", message: "Candidate completed Round 1 basic information.",
    link: `/interviews/${interviewId}`,
  });
  await audit(req, "round_one.confirm", "interview", interviewId, { candidateId, roundId });
  res.json({
    success: true, message: "Round 1 confirmed successfully", roundCompleted: true,
    nextRound: { roundNumber: 2, roundId: roundTwoId, status: roundTwoId ? "in_progress" : null },
  });
}));

export default router;
