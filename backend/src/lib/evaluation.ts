import { query } from "../config/database.js";
import { aiConfigured, env } from "../config/env.js";

/**
 * Evaluation engine.
 * Default: deterministic rubric — concept matching against the question's
 * reference concepts, MCQ correctness, answer relevance/length/structure.
 * Optional: OpenAI-compatible LLM (Groq/OpenRouter/Gemini-style endpoints)
 * when AI_API_KEY + AI_MODEL + AI_BASE_URL are set. On any LLM failure it
 * falls back to the rubric and labels method='rubric_fallback'.
 * Scores never use gender/age/caste/religion or any protected attribute;
 * the result is a recommendation for HR, not an automatic decision.
 */

export interface QuestionRow {
  id: string;
  question_text: string;
  reference_answer: string | null;
  reference_concepts: unknown;
  response_type: string | null;
  options: unknown;
  correct_option: string | null;
  max_marks: number | string;
  difficulty: string | null;
}

export interface AnswerScore {
  questionId: string;
  answerId: string;
  score: number; // 0..maxMarks
  maxScore: number;
  percent: number;
  matchedConcepts: string[];
  missingConcepts: string[];
  feedback: string;
  dimensions: Record<string, number>; // 0..100
}

const STOP = new Set(
  "the a an and or of to in is are for with on by at from as it this that be should can will when how what why".split(" ")
);

function conceptsOf(q: QuestionRow): string[] {
  let raw: unknown = q.reference_concepts;
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { raw = (raw as string).split(","); }
  }
  if (Array.isArray(raw) && raw.length) return (raw as unknown[]).map(String).map((s) => s.trim()).filter(Boolean);
  if (q.reference_answer) {
    // Derive concepts from reference answer keywords.
    const words = q.reference_answer.toLowerCase().replace(/[^a-z0-9\s-]/g, " ").split(/\s+/);
    const freq = new Map<string, number>();
    for (const w of words) if (w.length > 3 && !STOP.has(w)) freq.set(w, (freq.get(w) || 0) + 1);
    return [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([w]) => w);
  }
  return [];
}

function optionList(q: QuestionRow): { text: string; correct?: boolean }[] {
  let raw: unknown = q.options;
  if (typeof raw === "string") { try { raw = JSON.parse(raw); } catch { return []; } }
  if (!Array.isArray(raw)) return [];
  return raw.map((o: any) =>
    typeof o === "string" ? { text: o } : { text: String(o.text ?? o.label ?? ""), correct: !!o.correct }
  );
}

const clamp100 = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

export function scoreAnswer(
  q: QuestionRow,
  answerId: string,
  answerText: string | null,
  selectedOption: string | null
): AnswerScore {
  const maxScore = Number(q.max_marks) || 10;
  const text = (answerText || "").trim();
  const lower = text.toLowerCase();
  const concepts = conceptsOf(q);
  const matched = concepts.filter((c) => lower.includes(c.toLowerCase()));
  const missing = concepts.filter((c) => !matched.includes(c));
  const words = text ? text.split(/\s+/).length : 0;

  let percent: number;
  let feedback: string;
  const isMcq = (q.response_type || "").toLowerCase() === "mcq";
  if (isMcq) {
    const opts = optionList(q);
    const chosen = (selectedOption || text).trim().toLowerCase();
    const correctOpt = opts.find((o) => o.correct);
    const correctText = (q.correct_option || correctOpt?.text || "").trim().toLowerCase();
    const isCorrect = !!chosen && !!correctText && chosen === correctText;
    percent = isCorrect ? 100 : 0;
    feedback = isCorrect
      ? "Correct option selected."
      : `Incorrect option. Correct answer: ${q.correct_option || correctOpt?.text || "see reference"}.`;
    return {
      questionId: q.id, answerId, maxScore, percent,
      score: Math.round((percent / 100) * maxScore * 100) / 100,
      matchedConcepts: isCorrect ? concepts : [],
      missingConcepts: isCorrect ? [] : concepts,
      feedback,
      dimensions: {
        technical: percent, relevance: percent, understanding: percent,
        practical: percent, problem_solving: percent, communication: percent,
      },
    };
  }

  const conceptRatio = concepts.length ? matched.length / concepts.length : 0;
  const lengthScore = Math.min(1, words / 40); // ~40+ words = full length credit
  const structureScore = /because|so that|first|then|check|ensure|step/i.test(text) ? 1 : words > 15 ? 0.6 : 0.3;
  const practicalScore = /check|inspect|measure|adjust|clean|replace|report|inform|stop|isolate|test/i.test(text) ? 1 : 0.4;

  percent = clamp100(conceptRatio * 70 + lengthScore * 15 + structureScore * 15);
  if (!text) percent = 0;
  feedback = !text
    ? "No answer given."
    : `Covered ${matched.length}/${concepts.length || 0} reference concepts` +
      (missing.length ? `; missing: ${missing.slice(0, 5).join(", ")}.` : ".");
  return {
    questionId: q.id, answerId, maxScore, percent,
    score: Math.round((percent / 100) * maxScore * 100) / 100,
    matchedConcepts: matched, missingConcepts: missing, feedback,
    dimensions: {
      technical: clamp100(conceptRatio * 100),
      relevance: clamp100(conceptRatio * 70 + lengthScore * 30),
      understanding: clamp100(conceptRatio * 80 + structureScore * 20),
      practical: clamp100(practicalScore * 60 + conceptRatio * 40),
      problem_solving: clamp100(structureScore * 50 + conceptRatio * 50),
      communication: clamp100(lengthScore * 70 + structureScore * 30),
    },
  };
}

export interface OverallEvaluation {
  method: "rubric" | "rubric_fallback" | "llm";
  overallScore: number;
  dimensions: Record<string, number>;
  strengths: string[];
  gaps: string[];
  followUpQuestions: string[];
  summary: string;
  reasoning: string;
  recommendation: string;
  perAnswer: AnswerScore[];
}

function rubricOverall(perAnswer: AnswerScore[]): Omit<OverallEvaluation, "method" | "perAnswer"> {
  const dims = ["technical", "relevance", "understanding", "practical", "problem_solving", "communication"];
  const dimensions: Record<string, number> = {};
  for (const d of dims) {
    dimensions[d] = perAnswer.length
      ? clamp100(perAnswer.reduce((s, a) => s + (a.dimensions[d] || 0), 0) / perAnswer.length)
      : 0;
  }
  const overallScore = perAnswer.length
    ? Math.round((perAnswer.reduce((s, a) => s + a.percent, 0) / perAnswer.length) * 100) / 100
    : 0;
  const strengths = dims.filter((d) => dimensions[d]! >= 70).map((d) => `Strong ${d.replace("_", " ")} (${dimensions[d]}/100)`);
  const gaps = dims.filter((d) => dimensions[d]! < 50).map((d) => `Needs improvement: ${d.replace("_", " ")} (${dimensions[d]}/100)`);
  const missingAll = [...new Set(perAnswer.flatMap((a) => a.missingConcepts))].slice(0, 6);
  const followUpQuestions = missingAll.map((c) => `Can you explain more about ${c} in this job context?`);
  const recommendation =
    overallScore >= 75 ? "recommended" : overallScore >= 55 ? "consider" : "not_recommended";
  return {
    overallScore, dimensions, strengths, gaps, followUpQuestions,
    summary: `Rubric evaluation of ${perAnswer.length} answer(s): overall ${overallScore}/100. Recommendation (for HR decision): ${recommendation}.`,
    reasoning:
      "Deterministic rubric: reference-concept coverage (70%), answer depth/length (15%), structured explanation (15%); MCQ answers scored on correctness. No protected attributes used.",
    recommendation,
  };
}

async function llmOverall(
  items: { question: string; answer: string; concepts: string[] }[],
  perAnswer: AnswerScore[]
): Promise<Omit<OverallEvaluation, "method" | "perAnswer"> | null> {
  if (!aiConfigured()) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(`${env.aiBaseUrl}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.aiApiKey}`,
      },
      body: JSON.stringify({
        model: env.aiModel,
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content:
              "You evaluate textile-mill job interview answers. Score ONLY job-relevant content. Never use gender, age, caste, religion or other protected attributes. Reply with strict JSON only: {\"overallScore\":0-100,\"dimensions\":{\"technical\":0,\"relevance\":0,\"understanding\":0,\"practical\":0,\"problem_solving\":0,\"communication\":0},\"strengths\":[],\"gaps\":[],\"followUpQuestions\":[],\"summary\":\"\",\"reasoning\":\"\"}",
          },
          { role: "user", content: JSON.stringify(items) },
        ],
      }),
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const content: string = data?.choices?.[0]?.message?.content || "";
    const jsonText = content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1);
    const parsed = JSON.parse(jsonText);
    const overallScore = clamp100(Number(parsed.overallScore));
    const base = rubricOverall(perAnswer);
    return {
      overallScore,
      dimensions: { ...base.dimensions, ...(parsed.dimensions || {}) },
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths.map(String) : base.strengths,
      gaps: Array.isArray(parsed.gaps) ? parsed.gaps.map(String) : base.gaps,
      followUpQuestions: Array.isArray(parsed.followUpQuestions)
        ? parsed.followUpQuestions.map(String) : base.followUpQuestions,
      summary: String(parsed.summary || base.summary),
      reasoning: String(parsed.reasoning || "LLM evaluation over rubric per-answer scores."),
      recommendation:
        overallScore >= 75 ? "recommended" : overallScore >= 55 ? "consider" : "not_recommended",
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Evaluate all answers in a round; persist per-answer + overall rows. */
export async function evaluateRound(roundId: string, evaluatedByUserId?: string | null) {
  const roundRes = await query(
    `SELECT ir.*, i.candidate_id, i.application_id FROM interview_rounds ir
     JOIN interviews i ON i.id = ir.interview_id WHERE ir.id=$1`,
    [roundId]
  );
  if (!roundRes.rows.length) throw new Error("Round not found");
  const round = roundRes.rows[0];

  const ansRes = await query(
    `SELECT ca.id AS answer_id, ca.answer_text, ca.transcript, ca.selected_option,
            q.id, q.question_text, q.reference_answer, q.reference_concepts,
            q.response_type, q.options, q.correct_option, q.max_marks, q.difficulty
     FROM candidate_answers ca JOIN questions q ON q.id = ca.question_id
     WHERE ca.round_id=$1 ORDER BY ca.answered_at ASC`,
    [roundId]
  );

  const perAnswer: AnswerScore[] = ansRes.rows.map((r: any) =>
    scoreAnswer(r as QuestionRow, r.answer_id, r.answer_text || r.transcript, r.selected_option)
  );

  for (const a of perAnswer) {
    await query(
      `INSERT INTO answer_evaluations
         (answer_id, score, max_score, matched_concepts, missing_concepts, feedback, evaluated_by, dimensions)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (answer_id) DO UPDATE SET
         score=EXCLUDED.score, max_score=EXCLUDED.max_score,
         matched_concepts=EXCLUDED.matched_concepts, missing_concepts=EXCLUDED.missing_concepts,
         feedback=EXCLUDED.feedback, evaluated_by=EXCLUDED.evaluated_by,
         dimensions=EXCLUDED.dimensions, evaluated_at=NOW()`,
      [
        a.answerId, a.score, a.maxScore, JSON.stringify(a.matchedConcepts),
        JSON.stringify(a.missingConcepts), a.feedback,
        aiConfigured() ? "llm+rubric" : "rubric", JSON.stringify(a.dimensions),
      ]
    );
  }

  let method: OverallEvaluation["method"] = "rubric";
  let overall = rubricOverall(perAnswer);
  if (aiConfigured()) {
    const llm = await llmOverall(
      ansRes.rows.map((r: any) => ({
        question: r.question_text,
        answer: r.answer_text || r.transcript || r.selected_option || "",
        concepts: conceptsOf(r as QuestionRow),
      })),
      perAnswer
    );
    if (llm) { overall = llm; method = "llm"; }
    else method = "rubric_fallback";
  }

  const d = overall.dimensions;
  const existing = await query(`SELECT id FROM interview_evaluations WHERE round_id=$1`, [roundId]);
  const params = [
    round.interview_id, roundId, round.application_id ?? null, round.candidate_id,
    method, overall.overallScore,
    d.technical ?? null, d.relevance ?? null, d.understanding ?? null,
    d.practical ?? null, d.problem_solving ?? null, d.communication ?? null,
    JSON.stringify(overall.strengths), JSON.stringify(overall.gaps),
    JSON.stringify(overall.followUpQuestions), overall.summary, overall.reasoning,
    overall.recommendation,
    JSON.stringify(perAnswer.map((a) => ({ answerId: a.answerId, questionId: a.questionId, percent: a.percent }))),
    evaluatedByUserId ?? null,
  ];
  let row: any;
  if (existing.rows.length) {
    const r = await query(
      `UPDATE interview_evaluations SET
         interview_id=$1, application_id=$3, candidate_id=$4, method=$5, overall_score=$6,
         technical_score=$7, relevance_score=$8, understanding_score=$9, practical_score=$10,
         problem_solving_score=$11, communication_score=$12, strengths=$13, gaps=$14,
         follow_up_questions=$15, summary=$16, reasoning=$17, recommendation=$18,
         answer_refs=$19, created_by=$20, updated_at=NOW()
       WHERE round_id=$2 RETURNING *`,
      params
    );
    row = r.rows[0];
  } else {
    const r = await query(
      `INSERT INTO interview_evaluations
         (interview_id, round_id, application_id, candidate_id, method, overall_score,
          technical_score, relevance_score, understanding_score, practical_score,
          problem_solving_score, communication_score, strengths, gaps,
          follow_up_questions, summary, reasoning, recommendation, answer_refs, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
       RETURNING *`,
      params
    );
    row = r.rows[0];
  }
  return { evaluation: row, perAnswer, method };
}
