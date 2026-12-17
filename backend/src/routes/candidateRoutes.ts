import { Router } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import { randomUUID } from "crypto";
import { query } from "../config/database.js";
import { env } from "../config/env.js";
import { audit, isHr, requireAuth, requirePermission, requireRole } from "../lib/auth.js";
import {
  HttpError, Where, assertCandidateAccess, asyncHandler, bool,
  candidateValuesFromBody, findDuplicateCandidate, isEmail, nextCandidateCode,
  normalizeEmail, normalizePhone, optStr, paged, pagination, requireUuid, str,
} from "../lib/utils.js";
import { parseCsv, toCsv } from "../lib/csv.js";
import { toXlsx } from "../lib/xlsx.js";

const router = Router();
router.use(requireAuth);

const photoDir = path.join(env.uploadDir, "candidate-photos");
const docDir = path.join(env.uploadDir, "documents");
fs.mkdirSync(photoDir, { recursive: true });
fs.mkdirSync(docDir, { recursive: true });

const photoUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, photoDir),
    filename: (req, _file, cb) => cb(null, `${String(req.params.id)}.jpg`),
  }),
  limits: { fileSize: env.maxUploadMb * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith("image/")) return cb(new Error("Only image files are allowed"));
    cb(null, true);
  },
});

const DOC_TYPES: Record<string, string[]> = {
  ".pdf": ["application/pdf"],
  ".jpg": ["image/jpeg"], ".jpeg": ["image/jpeg"], ".png": ["image/png"],
  ".doc": ["application/msword"],
  ".docx": ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
};
const docUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.maxUploadMb * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowed = DOC_TYPES[ext];
    if (!allowed || !allowed.includes(file.mimetype)) {
      return cb(new Error(`Document type not allowed (${ext || file.mimetype}). Allowed: PDF, JPG, PNG, DOC, DOCX`));
    }
    cb(null, true);
  },
});
const csvUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const EXPORT_COLUMNS = [
  "candidate_code", "full_name", "phone", "email", "age", "gender", "district", "state",
  "education", "qualification", "experience_years", "previous_company", "previous_designation",
  "expected_salary", "notice_period", "availability", "status", "source", "current_stage",
  "preferred_department_name", "created_at",
];

function candidateFilters(req: any): Where {
  const w = new Where();
  const user = req.user!;
  if (user.role === "candidate") w.add("c.id = ?", user.candidateId ?? "00000000-0000-0000-0000-000000000000");
  if (user.role === "department_manager") {
    w.add("(c.preferred_department_id = ? OR c.id IN (SELECT candidate_id FROM applications WHERE department_id=?))", user.departmentId);
  }
  if (user.role === "interviewer") {
    w.addRaw(`c.id IN (SELECT candidate_id FROM interviews WHERE interviewer_id='${user.id}' OR id IN (SELECT interview_id FROM interview_assignments WHERE interviewer_id='${user.id}'))`);
  }
  const q = req.query;
  if (q.search) w.add("(c.full_name ILIKE ? OR c.candidate_code ILIKE ? OR c.phone ILIKE ? OR c.email ILIKE ?)", `%${String(q.search)}%`);
  w.add("c.preferred_department_id = ?", optStr(q, "departmentId", "preferredDepartmentId"));
  w.add("c.status = ?", optStr(q, "status"));
  w.add("c.current_stage = ?", optStr(q, "stage", "currentStage"));
  w.add("c.source = ?", optStr(q, "source"));
  if (q.departmentName) w.add("d.name ILIKE ?", `%${String(q.departmentName)}%`);
  return w;
}

/* ---------- export (before /:id) ---------- */
router.get("/export", requirePermission("candidates:export"), asyncHandler(async (req, res) => {
  const format = String(req.query.format || "csv").toLowerCase();
  const w = candidateFilters(req);
  const r = await query(
    `SELECT c.*, d.name AS preferred_department_name FROM candidates c
     LEFT JOIN departments d ON d.id=c.preferred_department_id
     ${w.sql()} ORDER BY c.created_at DESC LIMIT 10000`,
    w.values
  );
  await audit(req, "candidate.export", "candidate", null, { format, count: r.rows.length });
  if (format === "xlsx") {
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="candidates.xlsx"');
    res.send(toXlsx(r.rows, EXPORT_COLUMNS, "Candidates"));
    return;
  }
  if (format !== "csv") throw new HttpError(400, "format must be csv or xlsx");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="candidates.csv"');
  res.send(toCsv(r.rows, EXPORT_COLUMNS));
}));

/* ---------- CSV import preview/commit ---------- */
function csvTextFromRequest(req: any): string {
  if (req.file?.buffer) return req.file.buffer.toString("utf8");
  if (typeof req.body === "string" && req.body.trim()) return req.body;
  if (req.body?.csv && typeof req.body.csv === "string") return req.body.csv;
  throw new HttpError(400, "Provide CSV as multipart file field 'file', JSON {csv: \"...\"}, or text/csv body");
}

const IMPORT_HEADER_MAP: Record<string, string> = {
  full_name: "fullName", name: "fullName", fullname: "fullName",
  phone: "phone", mobile: "phone", email: "email", age: "age", gender: "gender",
  district: "district", state: "state", pin_code: "pinCode", pincode: "pinCode",
  education: "education", qualification: "qualification",
  experience_years: "experienceYears", experience: "experienceYears",
  previous_company: "previousCompany", previous_designation: "previousDesignation",
  expected_salary: "expectedSalary", notice_period: "noticePeriod",
  availability: "availability", skills: "skills", languages: "languages",
  address: "address", blood_group: "bloodGroup", source: "source",
  candidate_code: "candidateCode",
};

async function analyseImportRows(rows: Record<string, string>[]) {
  const valid: Record<string, unknown>[] = [];
  const duplicates: Record<string, unknown>[] = [];
  const invalid: Record<string, unknown>[] = [];
  const seenPhone = new Set<string>();
  const seenEmail = new Set<string>();
  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i]!;
    const body: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw)) {
      const mapped = IMPORT_HEADER_MAP[k.trim().toLowerCase().replace(/\s+/g, "_")];
      if (mapped) body[mapped] = v;
    }
    const rowNo = i + 2; // header is row 1
    const fullName = str(body.fullName);
    const phone = normalizePhone(str(body.phone));
    const email = normalizeEmail(str(body.email));
    if (!fullName) { invalid.push({ row: rowNo, reason: "full_name is required", data: raw }); continue; }
    if (!phone && !email) { invalid.push({ row: rowNo, reason: "phone or email is required", data: raw }); continue; }
    if (email && !isEmail(email)) { invalid.push({ row: rowNo, reason: "invalid email", data: raw }); continue; }
    if (phone && phone.length < 10) { invalid.push({ row: rowNo, reason: "invalid phone", data: raw }); continue; }
    if ((phone && seenPhone.has(phone)) || (email && seenEmail.has(email))) {
      duplicates.push({ row: rowNo, reason: "duplicate within file", data: raw }); continue;
    }
    const dup = await findDuplicateCandidate(phone, email);
    if (dup) {
      duplicates.push({
        row: rowNo, reason: "already exists", existingCandidateId: dup.id,
        existingCandidateCode: dup.candidate_code, data: raw,
      });
      continue;
    }
    if (phone) seenPhone.add(phone);
    if (email) seenEmail.add(email);
    valid.push({ row: rowNo, body });
  }
  return { valid, duplicates, invalid, total: rows.length };
}

router.post("/import/preview", requirePermission("candidates:import"), csvUpload.single("file"),
  asyncHandler(async (req, res) => {
    const rows = parseCsv(csvTextFromRequest(req));
    if (!rows.length) throw new HttpError(400, "CSV has no data rows");
    const result = await analyseImportRows(rows);
    res.json({
      success: true,
      data: {
        total: result.total, validCount: result.valid.length,
        duplicateCount: result.duplicates.length, invalidCount: result.invalid.length,
        valid: result.valid.map((v: any) => ({ row: v.row, fullName: v.body.fullName, phone: v.body.phone, email: v.body.email })),
        duplicates: result.duplicates, invalid: result.invalid,
      },
    });
  }));

router.post("/import/commit", requirePermission("candidates:import"), csvUpload.single("file"),
  asyncHandler(async (req, res) => {
    const rows = parseCsv(csvTextFromRequest(req));
    if (!rows.length) throw new HttpError(400, "CSV has no data rows");
    const result = await analyseImportRows(rows);
    let imported = 0;
    const importedIds: string[] = [];
    for (const item of result.valid as any[]) {
      const values = candidateValuesFromBody(item.body);
      values.candidate_code = str(item.body.candidateCode) || (await nextCandidateCode());
      if (!values.source) values.source = "csv_import";
      values.current_stage = "applied";
      const cols = Object.keys(values);
      const created = await query(
        `INSERT INTO candidates (${cols.join(", ")})
         VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
        cols.map((c) => values[c])
      );
      importedIds.push(created.rows[0].id);
      imported++;
    }
    const report = {
      total: result.total, imported,
      duplicates: result.duplicates, invalid: result.invalid, importedIds,
    };
    const job = await query(
      `INSERT INTO import_jobs (import_type, file_name, status, total_rows, success_count, duplicate_count, invalid_count, report, created_by)
       VALUES ('candidates',$1,'completed',$2,$3,$4,$5,$6,$7) RETURNING *`,
      [(req as any).file?.originalname ?? null, result.total, imported,
       result.duplicates.length, result.invalid.length, JSON.stringify(report), req.user!.id]
    );
    await audit(req, "candidate.import", "import_job", job.rows[0].id,
      { total: result.total, imported, duplicates: result.duplicates.length, invalid: result.invalid.length });
    res.status(201).json({ success: true, data: { importJob: job.rows[0], ...report } });
  }));

/* ---------- list / create ---------- */
router.get("/", asyncHandler(async (req, res) => {
  const w = candidateFilters(req);
  const sortMap: Record<string, string> = {
    created_at: "c.created_at", full_name: "c.full_name",
    experience_years: "c.experience_years", candidate_code: "c.candidate_code",
  };
  const sort = sortMap[String(req.query.sort || "created_at")] || "c.created_at";
  const dir = String(req.query.order || "desc").toLowerCase() === "asc" ? "ASC" : "DESC";
  const total = await query(
    `SELECT COUNT(*)::int AS c FROM candidates c LEFT JOIN departments d ON d.id=c.preferred_department_id ${w.sql()}`,
    w.values
  );
  const p = pagination(req, 50);
  const r = await query(
    `SELECT c.*, d.name AS preferred_department_name,
       COALESCE(ac.c,0)::int AS application_count
     FROM candidates c LEFT JOIN departments d ON d.id=c.preferred_department_id
     LEFT JOIN (SELECT candidate_id, COUNT(*)::int AS c FROM applications GROUP BY candidate_id) ac ON ac.candidate_id=c.id
     ${w.sql()} ORDER BY ${sort} ${dir} NULLS LAST
     LIMIT $${w.values.length + 1} OFFSET $${w.values.length + 2}`,
    [...w.values, p.pageSize, p.offset]
  );
  paged(res, r.rows, Number(total.rows[0].c), p);
}));

router.post("/", requireRole("super_admin", "hr_admin", "hr_executive"), asyncHandler(async (req, res) => {
  const body = req.body ?? {};
  const fullName = str(body.fullName ?? body.full_name ?? body.name);
  if (!fullName) throw new HttpError(400, "fullName is required");
  const values = candidateValuesFromBody(body);
  values.full_name = fullName;
  const dup = await findDuplicateCandidate(
    (values.phone as string) || null, (values.email as string) || null
  );
  if (dup && body.allowDuplicate !== true) {
    throw new HttpError(409, "Candidate with this phone/email already exists", {
      existingCandidateId: dup.id, existingCandidateCode: dup.candidate_code,
    });
  }
  values.candidate_code = str(body.candidateCode ?? body.candidate_code) || (await nextCandidateCode());
  if (!values.candidate_level) values.candidate_level = "workmen";
  if (!values.source) values.source = "hr_created";
  if (!values.current_stage) values.current_stage = "applied";
  const cols = Object.keys(values);
  const r = await query(
    `INSERT INTO candidates (${cols.join(", ")})
     VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`,
    cols.map((c) => values[c])
  );
  await audit(req, "candidate.create", "candidate", r.rows[0].id, { code: values.candidate_code });
  res.status(201).json({ success: true, data: r.rows[0] });
}));

/* ---------- detail / update ---------- */
router.get("/:id", asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  await assertCandidateAccess(req, id);
  const r = await query(
    `SELECT c.*, d.name AS preferred_department_name FROM candidates c
     LEFT JOIN departments d ON d.id=c.preferred_department_id WHERE c.id=$1`, [id]
  );
  if (!r.rows.length) throw new HttpError(404, "Candidate not found");
  res.json({ success: true, data: r.rows[0] });
}));

const updateCandidate = asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  await assertCandidateAccess(req, id);
  if (req.user!.role === "interviewer") throw new HttpError(403, "Interviewers cannot edit candidates");
  const body = { ...(req.body ?? {}) };
  // Candidates cannot change their own status/source/stage.
  if (req.user!.role === "candidate") { delete body.status; delete body.source; }
  const values = candidateValuesFromBody(body);
  if (!Object.keys(values).length) throw new HttpError(400, "No updatable fields provided");
  const dup = await findDuplicateCandidate(
    (values.phone as string) || null, (values.email as string) || null, id
  );
  if (dup && isHr(req.user) && body.allowDuplicate !== true) {
    throw new HttpError(409, "Another candidate with this phone/email already exists", {
      existingCandidateId: dup.id, existingCandidateCode: dup.candidate_code,
    });
  }
  if (values.consent_data_processing === true || values.consent_documents === true) {
    values.consent_at = new Date().toISOString();
  }
  const cols = Object.keys(values);
  const r = await query(
    `UPDATE candidates SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(", ")}, updated_at=NOW()
     WHERE id=$${cols.length + 1} RETURNING *`,
    [...cols.map((c) => values[c]), id]
  );
  if (!r.rows.length) throw new HttpError(404, "Candidate not found");
  await audit(req, "candidate.update", "candidate", id, { fields: cols });
  res.json({ success: true, data: r.rows[0] });
});
router.put("/:id", updateCandidate);
router.patch("/:id", updateCandidate);

/** GET /api/candidates/:id/timeline */
router.get("/:id/timeline", asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  await assertCandidateAccess(req, id);
  const [history, applications, interviews, documents, onboarding] = await Promise.all([
    query(`SELECT * FROM candidate_status_history WHERE candidate_id=$1 ORDER BY created_at ASC`, [id]),
    query(`SELECT a.*, v.title AS vacancy_title FROM applications a
           LEFT JOIN vacancies v ON v.id=a.vacancy_id WHERE a.candidate_id=$1 ORDER BY a.applied_at ASC`, [id]),
    query(`SELECT i.*, jr.name AS job_role_name FROM interviews i
           LEFT JOIN job_roles jr ON jr.id=i.job_role_id WHERE i.candidate_id=$1 ORDER BY i.created_at ASC`, [id]),
    query(`SELECT id, document_type, file_name, mime_type, size_bytes, verification_status, created_at
           FROM candidate_documents WHERE candidate_id=$1 ORDER BY created_at ASC`, [id]),
    query(`SELECT * FROM onboarding_records WHERE candidate_id=$1 ORDER BY created_at ASC`, [id]),
  ]);
  res.json({
    success: true,
    data: {
      candidateId: id, statusHistory: history.rows, applications: applications.rows,
      interviews: interviews.rows, documents: documents.rows, onboarding: onboarding.rows,
    },
  });
}));

/** GET /api/candidates/:id/round-one — legacy Round 1 detail (now auth-scoped). */
router.get("/:id/round-one", asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  await assertCandidateAccess(req, id);
  const r = await query(
    `SELECT roa.id, roa.question_id, roa.answer_text, roa.normalized_value,
            roa.answer_mode, roa.answered_at, roq.question_text, roq.field_key
     FROM round_one_answers roa
     JOIN round_one_questions roq ON roq.id = roa.question_id
     JOIN interview_rounds ir ON ir.id = roa.round_id
     JOIN interviews i ON i.id = ir.interview_id
     WHERE i.candidate_id = $1 AND ir.round_number = 1
     ORDER BY roq.display_order ASC`,
    [id]
  );
  res.json({ success: true, data: r.rows });
}));

/* ---------- photo (auth-protected; no public /uploads) ---------- */
router.post("/:id/photo", asyncHandler(async (req, res, next) => {
  const id = requireUuid(req.params.id, "id");
  await assertCandidateAccess(req, id);
  photoUpload.single("photo")(req, res, async (err: unknown) => {
    if (err) return next(err instanceof Error ? new HttpError(400, err.message) : err);
    try {
      if (!req.file) throw new HttpError(400, "Photo is required (multipart field 'photo')");
      const photoUrl = `/api/candidates/${id}/photo`;
      const r = await query(
        `UPDATE candidates SET candidate_photo_url=$1, updated_at=NOW() WHERE id=$2 RETURNING *`,
        [photoUrl, id]
      );
      if (!r.rows.length) throw new HttpError(404, "Candidate not found");
      await audit(req, "candidate.photo_upload", "candidate", id, {});
      res.json({ success: true, data: r.rows[0] });
    } catch (e) { next(e); }
  });
}));

router.get("/:id/photo", asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  await assertCandidateAccess(req, id);
  const r = await query(`SELECT candidate_photo_url FROM candidates WHERE id=$1`, [id]);
  if (!r.rows.length) throw new HttpError(404, "Candidate not found");
  const stored = r.rows[0].candidate_photo_url as string | null;
  // Legacy rows store /uploads/candidate-photos/<file>; serve that file by basename only.
  const fileName = stored ? path.basename(stored) : `${id}.jpg`;
  const filePath = path.join(photoDir, fileName);
  if (!fs.existsSync(filePath)) throw new HttpError(404, "Candidate photo not found");
  res.setHeader("Content-Type", "image/jpeg");
  res.setHeader("Cache-Control", "private, max-age=300");
  fs.createReadStream(filePath).pipe(res);
}));

/* ---------- documents ---------- */
router.post("/:id/documents", asyncHandler(async (req, res, next) => {
  const id = requireUuid(req.params.id, "id");
  await assertCandidateAccess(req, id);
  docUpload.single("file")(req, res, async (err: unknown) => {
    if (err) return next(err instanceof Error ? new HttpError(400, err.message) : err);
    try {
      if (!req.file) throw new HttpError(400, "Document file is required (multipart field 'file')");
      const consent = bool(req.body?.consentGiven ?? req.body?.consent);
      if (consent !== true) {
        throw new HttpError(400, "consentGiven=true is required to store candidate documents");
      }
      const ext = path.extname(req.file.originalname).toLowerCase();
      const safeBase = path.basename(req.file.originalname, ext).replace(/[^a-zA-Z0-9-_]/g, "_").slice(0, 60);
      const storedName = `${randomUUID()}-${safeBase}${ext}`;
      const dir = path.join(docDir, id);
      fs.mkdirSync(dir, { recursive: true });
      const storedPath = path.join(dir, storedName);
      fs.writeFileSync(storedPath, req.file.buffer);
      const r = await query(
        `INSERT INTO candidate_documents
           (candidate_id, document_type, file_name, stored_path, mime_type, size_bytes, consent_given, uploaded_by)
         VALUES ($1,$2,$3,$4,$5,$6,TRUE,$7) RETURNING *`,
        [id, str(req.body?.documentType) || "other", req.file.originalname, storedPath,
         req.file.mimetype, req.file.size, req.user!.id]
      );
      await query(
        `UPDATE candidates SET consent_documents=TRUE, consent_at=NOW(), updated_at=NOW() WHERE id=$1`, [id]
      );
      await audit(req, "candidate.document_upload", "candidate_document", r.rows[0].id, { candidateId: id });
      const { stored_path, ...pub } = r.rows[0];
      res.status(201).json({ success: true, data: pub });
    } catch (e) { next(e); }
  });
}));

router.get("/:id/documents", asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  await assertCandidateAccess(req, id);
  const r = await query(
    `SELECT id, candidate_id, document_type, file_name, mime_type, size_bytes,
            consent_given, verification_status, uploaded_by, created_at, updated_at
     FROM candidate_documents WHERE candidate_id=$1 ORDER BY created_at DESC`, [id]
  );
  res.json({ success: true, data: r.rows });
}));

router.get("/:id/documents/:docId/download", asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const docId = requireUuid(req.params.docId, "docId");
  await assertCandidateAccess(req, id);
  const r = await query(
    `SELECT * FROM candidate_documents WHERE id=$1 AND candidate_id=$2`, [docId, id]
  );
  if (!r.rows.length) throw new HttpError(404, "Document not found");
  const doc = r.rows[0];
  if (!fs.existsSync(doc.stored_path)) throw new HttpError(404, "Document file missing on server");
  await audit(req, "candidate.document_download", "candidate_document", docId, { candidateId: id });
  res.setHeader("Content-Type", doc.mime_type || "application/octet-stream");
  res.setHeader("Content-Disposition", `attachment; filename="${String(doc.file_name).replace(/"/g, "")}"`);
  fs.createReadStream(doc.stored_path).pipe(res);
}));

router.delete("/:id/documents/:docId", asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const docId = requireUuid(req.params.docId, "docId");
  await assertCandidateAccess(req, id);
  const r = await query(
    `DELETE FROM candidate_documents WHERE id=$1 AND candidate_id=$2 RETURNING stored_path`, [docId, id]
  );
  if (!r.rows.length) throw new HttpError(404, "Document not found");
  try { fs.unlinkSync(r.rows[0].stored_path); } catch { /* already gone */ }
  await audit(req, "candidate.document_delete", "candidate_document", docId, { candidateId: id });
  res.json({ success: true, message: "Document deleted" });
}));

export default router;
