import { Router } from "express";
import multer from "multer";
import { query } from "../config/database.js";
import { audit, isHr, requireAuth, requirePermission } from "../lib/auth.js";
import { HttpError, Where, asyncHandler, bool, num, optStr, paged, pagination, reqStr, requireUuid, str } from "../lib/utils.js";
import { parseCsv, toCsv } from "../lib/csv.js";

const router = Router();
router.use(requireAuth);
const csvUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const RESPONSE_TYPES = ["mcq", "text", "voice"];
const SCOPES = ["BASIC", "DOMAIN"];

function sanitizeForCandidate(q: any) {
  const { reference_answer, reference_concepts, correct_option, ...rest } = q;
  let options = rest.options;
  if (typeof options === "string") { try { options = JSON.parse(options); } catch { options = null; } }
  if (Array.isArray(options))
    options = options.map((o: any) => (typeof o === "string" ? { text: o } : { text: o.text }));
  return { ...rest, options };
}

/** Normalize question body (legacy BASIC/DOMAIN scope + new response_type). */
function questionValues(body: Record<string, any>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  // questionType may arrive as legacy scope (BASIC/DOMAIN) or new format (mcq/text/voice).
  let scope = optStr(body, "questionType", "question_type", "scope");
  let responseType = optStr(body, "responseType", "response_type", "questionFormat");
  if (scope && RESPONSE_TYPES.includes(scope.toLowerCase())) {
    responseType = scope.toLowerCase();
    scope = null;
  }
  if (scope) {
    scope = scope.toUpperCase();
    if (!SCOPES.includes(scope)) throw new HttpError(400, "questionType must be BASIC/DOMAIN (scope) or mcq/text/voice (format)");
    out.question_type = scope;
  }
  if (responseType) {
    responseType = responseType.toLowerCase();
    if (!RESPONSE_TYPES.includes(responseType))
      throw new HttpError(400, `responseType must be one of: ${RESPONSE_TYPES.join(", ")}`);
    out.response_type = responseType;
  }
  const map: Record<string, string> = {
    questionText: "question_text", referenceAnswer: "reference_answer",
    difficulty: "difficulty", category: "category", language: "language",
    experienceLevel: "experience_level", correctOption: "correct_option",
    domainId: "domain_id", departmentId: "department_id",
    jobRoleId: "job_role_id", categoryId: "category_id",
  };
  for (const [api, col] of Object.entries(map)) {
    const raw = body[api] !== undefined ? body[api] : body[col];
    if (raw !== undefined) out[col] = str(raw);
  }
  if (body.maxMarks !== undefined || body.max_marks !== undefined)
    out.max_marks = num(body.maxMarks ?? body.max_marks) ?? 10;
  if (body.options !== undefined) {
    out.options = body.options === null ? null : JSON.stringify(body.options);
  }
  if (body.referenceConcepts !== undefined || body.reference_concepts !== undefined) {
    const rc = body.referenceConcepts ?? body.reference_concepts;
    out.reference_concepts = JSON.stringify(
      Array.isArray(rc) ? rc : String(rc).split(",").map((s: string) => s.trim()).filter(Boolean)
    );
  }
  if (body.isActive !== undefined) out.is_active = bool(body.isActive) ?? true;
  if (body.isArchived !== undefined) out.is_archived = bool(body.isArchived) ?? false;
  return out;
}

async function syncDomainFromDepartment(values: Record<string, unknown>) {
  if (values.department_id && !values.domain_id) {
    const d = await query(
      `SELECT dom.id FROM domains dom JOIN departments dep ON dep.name=dom.name WHERE dep.id=$1`,
      [values.department_id]
    );
    if (d.rows.length) values.domain_id = d.rows[0].id;
  }
}

/** GET /api/questions — staff full; candidate sanitized (no reference answers). */
router.get("/", asyncHandler(async (req, res) => {
  const w = new Where();
  if (req.query.includeInactive !== "true" || !isHr(req.user)) w.addRaw("q.is_active=TRUE AND q.is_archived=FALSE");
  w.add("q.domain_id = ?", optStr(req.query as any, "domainId", "domain_id"));
  w.add("q.department_id = ?", optStr(req.query as any, "departmentId"));
  w.add("q.job_role_id = ?", optStr(req.query as any, "jobRoleId"));
  w.add("q.category_id = ?", optStr(req.query as any, "categoryId"));
  w.add("q.category = ?", optStr(req.query as any, "category"));
  w.add("q.difficulty = ?", optStr(req.query as any, "difficulty"));
  w.add("q.response_type = ?", optStr(req.query as any, "responseType"));
  const qt = optStr(req.query as any, "questionType");
  if (qt && SCOPES.includes(qt.toUpperCase())) w.add("q.question_type = ?", qt.toUpperCase());
  else if (qt && RESPONSE_TYPES.includes(qt.toLowerCase())) w.add("q.response_type = ?", qt.toLowerCase());
  if (req.query.search) w.add("q.question_text ILIKE ?", `%${String(req.query.search)}%`);
  const total = await query(`SELECT COUNT(*)::int AS c FROM questions q ${w.sql()}`, w.values);
  const p = pagination(req, 100);
  const r = await query(
    `SELECT q.*, d.name AS department_name, jr.name AS job_role_name, qc.name AS category_name
     FROM questions q
     LEFT JOIN departments d ON d.id=q.department_id
     LEFT JOIN job_roles jr ON jr.id=q.job_role_id
     LEFT JOIN question_categories qc ON qc.id=q.category_id
     ${w.sql()} ORDER BY q.created_at DESC
     LIMIT $${w.values.length + 1} OFFSET $${w.values.length + 2}`,
    [...w.values, p.pageSize, p.offset]
  );
  const rows = req.user!.role === "candidate" ? r.rows.map(sanitizeForCandidate) : r.rows;
  paged(res, rows, Number(total.rows[0].c), p);
}));

/** GET /api/questions/categories */
router.get("/categories", asyncHandler(async (_req, res) => {
  const r = await query(
    `SELECT * FROM question_categories WHERE is_active=TRUE ORDER BY name ASC`
  );
  res.json({ success: true, data: r.rows });
}));

router.post("/categories", requirePermission("questions:write"), asyncHandler(async (req, res) => {
  const name = reqStr(req.body ?? {}, "name");
  const r = await query(
    `INSERT INTO question_categories (name, description, department_id) VALUES ($1,$2,$3)
     ON CONFLICT (name) DO UPDATE SET is_active=TRUE RETURNING *`,
    [name, optStr(req.body, "description"), optStr(req.body, "departmentId")]
  );
  await audit(req, "question_category.create", "question_category", r.rows[0].id, { name });
  res.status(201).json({ success: true, data: r.rows[0] });
}));

/** GET /api/questions/export?format=csv (staff) */
router.get("/export", requirePermission("questions:read"), asyncHandler(async (req, res) => {
  if (req.user!.role === "candidate") throw new HttpError(403, "Insufficient role");
  const r = await query(
    `SELECT q.question_text, q.response_type, q.question_type, q.difficulty, q.category,
            q.language, q.max_marks, q.reference_answer, q.correct_option,
            d.name AS department_name, jr.name AS job_role_name, q.is_active
     FROM questions q
     LEFT JOIN departments d ON d.id=q.department_id
     LEFT JOIN job_roles jr ON jr.id=q.job_role_id
     ORDER BY q.created_at DESC LIMIT 10000`
  );
  await audit(req, "question.export", "question", null, { count: r.rows.length });
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="questions.csv"');
  res.send(toCsv(r.rows));
}));

/** POST /api/questions/import — CSV text/file/JSON {csv}. Columns: question_text, department, difficulty, category, response_type, reference_concepts, correct_option, options (pipe-separated) */
router.post("/import", requirePermission("questions:write"), csvUpload.single("file"),
  asyncHandler(async (req, res) => {
    const text = (req as any).file?.buffer?.toString("utf8")
      || (typeof req.body === "string" ? req.body : req.body?.csv);
    if (!text) throw new HttpError(400, "Provide CSV as multipart 'file', JSON {csv}, or text/csv body");
    const rows = parseCsv(text);
    if (!rows.length) throw new HttpError(400, "CSV has no data rows");
    let imported = 0;
    const invalid: Record<string, unknown>[] = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      const questionText = str(row.question_text ?? row.questionText ?? row.question);
      if (!questionText) { invalid.push({ row: i + 2, reason: "question_text required" }); continue; }
      let departmentId: string | null = null;
      let domainId: string | null = null;
      const deptName = str(row.department ?? row.department_name);
      if (deptName) {
        const d = await query(`SELECT id FROM departments WHERE lower(name)=lower($1)`, [deptName]);
        departmentId = d.rows[0]?.id ?? null;
        const dom = await query(`SELECT id FROM domains WHERE lower(name)=lower($1)`, [deptName]);
        domainId = dom.rows[0]?.id ?? null;
      }
      const responseType = (str(row.response_type) || "text").toLowerCase();
      const optionsRaw = str(row.options);
      const correct = str(row.correct_option);
      const options = optionsRaw
        ? optionsRaw.split("|").map((t) => ({ text: t.trim(), correct: t.trim() === correct }))
        : null;
      await query(
        `INSERT INTO questions
           (domain_id, department_id, question_text, reference_answer, reference_concepts,
            max_marks, difficulty, question_type, response_type, options, correct_option,
            category, language)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'DOMAIN',$8,$9,$10,$11,$12)`,
        [domainId, departmentId, questionText, str(row.reference_answer),
         row.reference_concepts ? JSON.stringify(row.reference_concepts.split(",").map((s) => s.trim()).filter(Boolean)) : null,
         num(row.max_marks) ?? 10, str(row.difficulty) || "medium",
         RESPONSE_TYPES.includes(responseType) ? responseType : "text",
         options ? JSON.stringify(options) : null, correct,
         str(row.category), str(row.language) || "en"]
      );
      imported++;
    }
    await audit(req, "question.import", "question", null, { imported, invalid: invalid.length });
    res.status(201).json({
      success: true,
      data: { total: rows.length, imported, invalidCount: invalid.length, invalid },
    });
  }));

router.get("/:id", asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const r = await query(`SELECT * FROM questions WHERE id=$1`, [id]);
  if (!r.rows.length) throw new HttpError(404, "Question not found");
  res.json({
    success: true,
    data: req.user!.role === "candidate" ? sanitizeForCandidate(r.rows[0]) : r.rows[0],
  });
}));

router.post("/", requirePermission("questions:write"), asyncHandler(async (req, res) => {
  const body = req.body ?? {};
  if (!str(body.questionText ?? body.question_text))
    throw new HttpError(400, "questionText is required");
  const values = questionValues(body);
  if (!values.question_type) values.question_type = values.department_id || values.domain_id ? "DOMAIN" : "BASIC";
  if (values.question_type === "DOMAIN" && !values.domain_id && !values.department_id)
    throw new HttpError(400, "domainId or departmentId is required for DOMAIN questions");
  await syncDomainFromDepartment(values);
  const cols = Object.keys(values);
  const r = await query(
    `INSERT INTO questions (${cols.join(", ")})
     VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`,
    cols.map((c) => values[c])
  );
  await audit(req, "question.create", "question", r.rows[0].id, {});
  res.status(201).json({ success: true, data: r.rows[0] });
}));

const updateQuestion = asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const values = questionValues(req.body ?? {});
  if (!Object.keys(values).length) throw new HttpError(400, "No updatable fields provided");
  await syncDomainFromDepartment(values);
  const cols = Object.keys(values);
  const r = await query(
    `UPDATE questions SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(", ")}, updated_at=NOW()
     WHERE id=$${cols.length + 1} RETURNING *`,
    [...cols.map((c) => values[c]), id]
  );
  if (!r.rows.length) throw new HttpError(404, "Question not found");
  await audit(req, "question.update", "question", id, {});
  res.json({ success: true, data: r.rows[0] });
});
router.put("/:id", requirePermission("questions:write"), updateQuestion);
router.patch("/:id", requirePermission("questions:write"), updateQuestion);

/** PATCH /api/questions/:id/status { isActive } (legacy) */
router.patch("/:id/status", requirePermission("questions:write"), asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  if (typeof req.body?.isActive !== "boolean")
    throw new HttpError(400, "isActive must be true or false");
  const r = await query(
    `UPDATE questions SET is_active=$1, updated_at=NOW() WHERE id=$2 RETURNING *`,
    [req.body.isActive, id]
  );
  if (!r.rows.length) throw new HttpError(404, "Question not found");
  res.json({ success: true, data: r.rows[0] });
}));

/** PATCH /api/questions/:id/archive */
router.patch("/:id/archive", requirePermission("questions:write"), asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const r = await query(
    `UPDATE questions SET is_archived=TRUE, is_active=FALSE, updated_at=NOW() WHERE id=$1 RETURNING *`, [id]
  );
  if (!r.rows.length) throw new HttpError(404, "Question not found");
  await audit(req, "question.archive", "question", id, {});
  res.json({ success: true, data: r.rows[0] });
}));

router.delete("/:id", requirePermission("questions:write"), asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const r = await query(
    `UPDATE questions SET is_archived=TRUE, is_active=FALSE, updated_at=NOW() WHERE id=$1 RETURNING *`, [id]
  );
  if (!r.rows.length) throw new HttpError(404, "Question not found");
  await audit(req, "question.delete_soft", "question", id, {});
  res.json({ success: true, data: r.rows[0], message: "Question archived (soft delete)" });
}));

export default router;
