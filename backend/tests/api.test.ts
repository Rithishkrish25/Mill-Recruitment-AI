/**
 * Integration tests against the real Express app + pg-mem (in-memory
 * Postgres-compatible DB). Migrations and seed run for real; only the
 * database engine is ephemeral. See backend/README.md for pg-mem caveats.
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import type { Server } from "http";

process.env.NODE_ENV = "test";
process.env.ALLOW_INMEMORY_DB = "true";
process.env.JWT_SECRET = "test-secret-for-integration-tests";
process.env.RATE_LIMIT_MAX = "100000";
process.env.AUTH_RATE_LIMIT_MAX = "100000";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "mill-uploads-"));
delete process.env.AI_API_KEY;
delete process.env.SMTP_HOST;

const { default: app } = await import("../src/app.js");
const { runMigrations } = await import("../src/db/migrate.js");
const { seedBase, seedDemoData } = await import("../src/db/seed.js");
const { query } = await import("../src/config/database.js");

let server: Server;
let base = "";
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};

async function api(method: string, url: string, opts: {
  token?: string; body?: unknown; raw?: BodyInit; headers?: Record<string, string>;
} = {}) {
  const headers: Record<string, string> = { ...(opts.headers || {}) };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let body: BodyInit | undefined = opts.raw;
  if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`${base}${url}`, { method, headers, body });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* csv/binary */ }
  return { status: res.status, json, text, headers: res.headers };
}
const login = async (email: string, password = "Demo@12345") => {
  const r = await api("POST", "/api/auth/login", { body: { email, password } });
  assert.equal(r.status, 200, `login ${email}: ${r.text}`);
  return r.json.data.token as string;
};

before(async () => {
  const applied = await runMigrations(() => undefined);
  assert.ok(applied.length >= 4, `migrations applied: ${applied.join(",")}`);
  // Re-running migrations is a no-op (idempotent tracking).
  assert.equal((await runMigrations(() => undefined)).length, 0);
  await seedBase(() => undefined);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  const addr = server.address() as { port: number };
  base = `http://127.0.0.1:${addr.port}`;
  tokens.admin = await login("admin@mill.local");
  tokens.hr = await login("hr.admin@mill.local");
  tokens.hrExec = await login("hr.exec@mill.local");
  tokens.manager = await login("manager.spinning@mill.local");
  tokens.interviewer = await login("interviewer@mill.local");
  tokens.candidate = await login("candidate@mill.local");
});

after(async () => {
  server?.close();
});

describe("seed + health + ai status", () => {
  it("seeded departments/questions/vacancies", async () => {
    const depts = await api("GET", "/api/departments");
    assert.equal(depts.status, 200);
    assert.ok(depts.json.data.length >= 18, `departments=${depts.json.data.length}`);
    ids.spinningDept = depts.json.data.find((d: any) => d.name === "Spinning").id;
    const q = await query(`SELECT COUNT(*)::int AS c FROM questions WHERE is_active=TRUE`);
    assert.ok(Number(q.rows[0].c) >= 40, `questions=${q.rows[0].c}`);
    const v = await api("GET", "/api/vacancies");
    assert.ok(v.json.data.length >= 20);
    assert.ok(v.json.data.every((x: any) => x.status === "published"), "public list = published only");
    ids.vacancy = v.json.data.find((x: any) => x.title === "Ring Frame Operator").id;
  });
  it("health + honest AI status (no key => rubric, not claimed AI)", async () => {
    const h = await api("GET", "/api/health");
    assert.equal(h.json.status, "ok");
    const ai = await api("GET", "/api/ai/status");
    assert.equal(ai.json.data.configured, false);
    assert.equal(ai.json.data.evaluationMethod, "rubric");
  });
});

describe("auth + RBAC", () => {
  it("rejects wrong password and unauthenticated access", async () => {
    const bad = await api("POST", "/api/auth/login", { body: { email: "admin@mill.local", password: "wrong-password" } });
    assert.equal(bad.status, 401);
    const noAuth = await api("GET", "/api/candidates");
    assert.equal(noAuth.status, 401);
  });
  it("candidate cannot access users/dashboard/export; me works", async () => {
    assert.equal((await api("GET", "/api/users", { token: tokens.candidate })).status, 403);
    assert.equal((await api("GET", "/api/dashboard/overview", { token: tokens.candidate })).status, 403);
    assert.equal((await api("GET", "/api/candidates/export", { token: tokens.candidate })).status, 403);
    assert.equal((await api("GET", "/api/audit-logs", { token: tokens.hrExec })).status, 403);
    const me = await api("GET", "/api/auth/me", { token: tokens.candidate });
    assert.equal(me.json.data.user.role, "candidate");
    assert.ok(me.json.data.candidate.id);
    ids.demoCandidate = me.json.data.candidate.id;
  });
  it("register creates candidate account; duplicate email 409", async () => {
    const r = await api("POST", "/api/auth/register", {
      body: { name: "Test Applicant", email: "applicant1@example.local", password: "Password@1", phone: "9876543210" },
    });
    assert.equal(r.status, 201, r.text);
    tokens.applicant = r.json.data.token;
    ids.applicantCandidate = r.json.data.candidateId;
    const dup = await api("POST", "/api/auth/register", {
      body: { name: "Again", email: "applicant1@example.local", password: "Password@1" },
    });
    assert.equal(dup.status, 409);
  });
});

describe("departments + vacancies CRUD", () => {
  it("department create/update/disable + manager assign", async () => {
    const created = await api("POST", "/api/departments", {
      token: tokens.hr, body: { name: "Test Department", code: "TEST" },
    });
    assert.equal(created.status, 201, created.text);
    ids.testDept = created.json.data.id;
    const mgr = await api("PATCH", `/api/departments/${ids.testDept}/manager`, {
      token: tokens.admin, body: { managerId: null },
    });
    assert.equal(mgr.status, 200);
    const disabled = await api("PATCH", `/api/departments/${ids.testDept}/disable`, { token: tokens.hr });
    assert.equal(disabled.json.data.is_active, false);
    // Candidate cannot write departments.
    assert.equal((await api("POST", "/api/departments", { token: tokens.candidate, body: { name: "Nope" } })).status, 403);
  });
  it("vacancy create -> publish -> public visible -> close", async () => {
    const created = await api("POST", "/api/vacancies", {
      token: tokens.hrExec,
      body: { title: "Test Operator", departmentId: ids.spinningDept, openings: 5, status: "draft" },
    });
    assert.equal(created.status, 201, created.text);
    ids.testVacancy = created.json.data.id;
    const pubList = await api("GET", "/api/vacancies?search=Test%20Operator");
    assert.equal(pubList.json.data.length, 0, "draft not public");
    const published = await api("PATCH", `/api/vacancies/${ids.testVacancy}/status`, {
      token: tokens.hr, body: { status: "published" },
    });
    assert.equal(published.json.data.status, "published");
    assert.ok(published.json.data.published_at);
    const pubList2 = await api("GET", "/api/vacancies?search=Test%20Operator");
    assert.equal(pubList2.json.data.length, 1);
    const progress = await api("GET", "/api/vacancies/hiring-progress", { token: tokens.hr });
    assert.ok(progress.json.data.length >= 18);
  });
});

describe("apply + duplicates + candidate search", () => {
  it("public apply creates candidate+application; duplicate apply 409", async () => {
    const beforeDash = await api("GET", "/api/dashboard/overview", { token: tokens.hr });
    const applied = await api("POST", "/api/applications/apply", {
      body: {
        vacancyId: ids.vacancy,
        candidate: {
          fullName: "Public Applicant", phone: "9812345678", email: "public@example.local",
          district: "Virudhunagar", education: "ITI", experienceYears: 3, consentDataProcessing: true,
        },
      },
    });
    assert.equal(applied.status, 201, applied.text);
    ids.application = applied.json.data.id;
    ids.publicCandidate = applied.json.data.candidate_id;
    assert.equal(applied.json.data.stage, "applied");
    const dup = await api("POST", "/api/applications/apply", {
      body: { vacancyId: ids.vacancy, candidate: { fullName: "Public Applicant", phone: "9812345678" } },
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.json.existingApplicationId, ids.application);
    const afterDash = await api("GET", "/api/dashboard/overview", { token: tokens.hr });
    assert.equal(
      afterDash.json.data.totals.totalApplications,
      beforeDash.json.data.totals.totalApplications + 1,
      "dashboard aggregates are real, not hardcoded"
    );
  });
  it("HR create candidate duplicate phone/email -> 409 with existing id", async () => {
    const dup = await api("POST", "/api/candidates", {
      token: tokens.hr, body: { fullName: "Copy Cat", phone: "9812345678" },
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.json.existingCandidateId, ids.publicCandidate);
  });
  it("candidate search + pagination shape", async () => {
    const r = await api("GET", "/api/candidates?search=Public&page=1&pageSize=1", { token: tokens.hr });
    assert.equal(r.status, 200);
    assert.equal(r.json.page, 1);
    assert.equal(r.json.pageSize, 1);
    assert.ok(r.json.total >= 1);
    assert.equal(r.json.data[0].full_name, "Public Applicant");
    // Candidate list is scoped to self only.
    const own = await api("GET", "/api/candidates", { token: tokens.candidate });
    assert.ok(own.json.data.every((c: any) => c.id === ids.demoCandidate));
    // Candidate cannot read another candidate.
    assert.equal((await api("GET", `/api/candidates/${ids.publicCandidate}`, { token: tokens.candidate })).status, 403);
  });
});

describe("stage change + history + notification", () => {
  it("PATCH stage writes history and notifies HR + candidate", async () => {
    const r = await api("PATCH", `/api/applications/${ids.application}/stage`, {
      token: tokens.hr, body: { stage: "shortlisted", note: "Good profile" },
    });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.data.stage, "shortlisted");
    const detail = await api("GET", `/api/applications/${ids.application}`, { token: tokens.hr });
    assert.ok(detail.json.data.history.some((h: any) => h.to_stage === "shortlisted"));
    const notifs = await api("GET", "/api/notifications", { token: tokens.hr });
    assert.ok(notifs.json.data.some((n: any) => n.type === "stage_change"));
    const bad = await api("PATCH", `/api/applications/${ids.application}/stage`, {
      token: tokens.hr, body: { stage: "not_a_stage" },
    });
    assert.equal(bad.status, 400);
    const pipeline = await api("GET", "/api/applications/pipeline", { token: tokens.hr });
    assert.ok(pipeline.json.data.counts.shortlisted >= 1);
  });
});

describe("round 1 flow (preserved)", () => {
  it("create interview, answer, confirm syncs candidate + stage", async () => {
    const created = await api("POST", "/api/interviews", {
      token: tokens.hr,
      body: { candidateId: ids.publicCandidate, applicationId: ids.application, departmentId: ids.spinningDept },
    });
    assert.equal(created.status, 201, created.text);
    ids.interview = created.json.data.id;
    const round1 = created.json.data.rounds.find((r: any) => r.round_number === 1);
    ids.round1 = round1.id;
    const questions = await api("GET", "/api/round-one/questions");
    assert.ok(questions.json.data.length >= 10);
    const answers: Record<string, string> = {
      full_name: "Public Applicant", age: "26", gender: "Male", blood_group: "O+",
      phone: "9812345678", email: "public@example.local", address: "Rajapalayam",
      education: "ITI Fitter", experience_years: "3", previous_company: "ABC Textiles",
    };
    // Public applicant has no account; HR submits on their behalf in this test.
    for (const q of questions.json.data) {
      const r = await api("POST", "/api/round-one/answers", {
        token: tokens.hr,
        body: {
          candidateId: ids.publicCandidate, interviewId: ids.interview, roundId: ids.round1,
          questionId: q.id, answerText: answers[q.field_key] || "test", answerMode: "text",
        },
      });
      assert.equal(r.status, 201, r.text);
      assert.equal(r.json.roundCompleted, false);
    }
    const confirm = await api("POST", "/api/round-one/confirm", {
      token: tokens.hr,
      body: { candidateId: ids.publicCandidate, interviewId: ids.interview, roundId: ids.round1 },
    });
    assert.equal(confirm.status, 200, confirm.text);
    assert.equal(confirm.json.roundCompleted, true);
    ids.round2 = confirm.json.nextRound.roundId;
    const app = await api("GET", `/api/applications/${ids.application}`, { token: tokens.hr });
    assert.equal(app.json.data.stage, "round1_completed");
    const cand = await api("GET", `/api/candidates/${ids.publicCandidate}`, { token: tokens.hr });
    assert.equal(cand.json.data.education, "ITI Fitter");
    assert.equal(cand.json.data.blood_group, "O+");
  });
});

describe("round 1 guest session (public portal)", () => {
  it("guest starts without account, multi-word name preserved, answers save", async () => {
    const session = await api("POST", "/api/round-one/session", {
      body: { fullName: "Bala Murugan", candidateLevel: "workmen" },
    });
    assert.equal(session.status, 201, session.text);
    assert.equal(session.json.data.fullName, "Bala Murugan");
    assert.equal(session.json.data.guest, true);
    assert.ok(session.json.data.token, "guest token issued");
    const guestToken = session.json.data.token;
    const questions = await api("GET", "/api/round-one/questions");
    const nameQ = questions.json.data.find((q: any) => q.field_key === "full_name");
    const ageQ = questions.json.data.find((q: any) => q.field_key === "age");
    for (const [q, value] of [[nameQ, "Bala Murugan"], [ageQ, "28"]] as const) {
      const r = await api("POST", "/api/round-one/answers", {
        token: guestToken,
        body: {
          candidateId: session.json.data.candidateId,
          interviewId: session.json.data.interviewId,
          roundId: session.json.data.roundId,
          questionId: q.id, answerText: value, normalizedValue: value, answerMode: "voice",
        },
      });
      assert.equal(r.status, 201, r.text);
    }
    const cand = await api("GET", `/api/candidates/${session.json.data.candidateId}`, { token: tokens.hr });
    assert.equal(cand.json.data.full_name, "Bala Murugan");
    // Guest cannot write another candidate's answers.
    const other = await api("POST", "/api/round-one/answers", {
      token: guestToken,
      body: {
        candidateId: ids.publicCandidate, interviewId: session.json.data.interviewId,
        roundId: session.json.data.roundId, questionId: nameQ.id, answerText: "X",
      },
    });
    assert.equal(other.status, 403);
  });
});

describe("round 2 + evaluation", () => {
  it("start selects dept questions, answers, submit stores evaluation", async () => {
    const start = await api("POST", "/api/round-two/start", {
      token: tokens.hr,
      body: { interviewId: ids.interview, departmentId: ids.spinningDept, count: 4 },
    });
    assert.equal(start.status, 201, start.text);
    assert.equal(start.json.data.questions.length, 4);
    assert.ok(start.json.data.questions.every((q: any) => q.reference_concepts === undefined),
      "reference concepts not leaked");
    ids.round2 = start.json.data.roundId;
    // HR view of questions to craft concept-rich answers (test only).
    for (const q of start.json.data.questions) {
      const full = await api("GET", `/api/questions/${q.id}`, { token: tokens.hr });
      const concepts: string[] = full.json.data.reference_concepts || [];
      const body: any = { roundId: ids.round2, questionId: q.id, answerMode: "text" };
      if (q.response_type === "mcq") body.selectedOption = full.json.data.correct_option;
      else body.answerText = `First I check ${concepts.join(", ")}. Then I inspect and adjust carefully because quality and safety matter, and I report to the supervisor.`;
      const r = await api("POST", "/api/round-two/answers", { token: tokens.hr, body });
      assert.equal(r.status, 201, r.text);
    }
    const submit = await api("POST", "/api/round-two/submit", {
      token: tokens.hr, body: { roundId: ids.round2 },
    });
    assert.equal(submit.status, 200, submit.text);
    assert.equal(submit.json.data.method, "rubric");
    assert.ok(Number(submit.json.data.evaluation.overall_score) > 50,
      `overall=${submit.json.data.evaluation.overall_score}`);
    assert.ok(submit.json.data.evaluation.technical_score !== null);
    assert.ok(submit.json.data.perAnswer.length === 4);
    const stored = await query(`SELECT * FROM interview_evaluations WHERE round_id=$1`, [ids.round2]);
    assert.equal(stored.rows.length, 1);
    const result = await api("GET", `/api/round-two/result/${ids.round2}`, { token: tokens.hr });
    assert.equal(result.json.data.evaluation.id, stored.rows[0].id);
    const app = await api("GET", `/api/applications/${ids.application}`, { token: tokens.hr });
    assert.equal(app.json.data.stage, "round2_completed");
  });
});

describe("interview scheduling ops", () => {
  it("schedule, assign interviewer, reschedule, cancel", async () => {
    const me = await api("GET", "/api/auth/me", { token: tokens.interviewer });
    const scheduled = await api("POST", "/api/interviews/schedule", {
      token: tokens.hr,
      body: {
        candidateId: ids.applicantCandidate, departmentId: ids.spinningDept,
        scheduledAt: new Date(Date.now() + 86400000).toISOString(),
        interviewerId: me.json.data.user.id, mode: "in_person", location: "HR office",
      },
    });
    assert.equal(scheduled.status, 201, scheduled.text);
    const iid = scheduled.json.data.id;
    assert.equal(scheduled.json.data.status, "scheduled");
    // Interviewer can see assigned interview; another candidate cannot.
    assert.equal((await api("GET", `/api/interviews/${iid}`, { token: tokens.interviewer })).status, 200);
    assert.equal((await api("GET", `/api/interviews/${iid}`, { token: tokens.candidate })).status, 403);
    const resched = await api("PATCH", `/api/interviews/${iid}/reschedule`, {
      token: tokens.hr, body: { scheduledAt: new Date(Date.now() + 2 * 86400000).toISOString() },
    });
    assert.equal(resched.status, 200);
    const cancelled = await api("PATCH", `/api/interviews/${iid}/cancel`, { token: tokens.hr });
    assert.equal(cancelled.json.data.status, "cancelled");
  });
});

describe("import / export", () => {
  const csv = [
    "full_name,phone,email,district,education,experience_years",
    "Import One,9811111111,import1@example.local,Madurai,ITI,2",
    "Import Two,9822222222,import2@example.local,Theni,Diploma,4",
    "Duplicate Public,9812345678,dup@example.local,Madurai,ITI,1",
    ",9833333333,noname@example.local,Madurai,ITI,1",
    "Bad Email,9844444444,not-an-email,Madurai,ITI,1",
  ].join("\n");
  it("preview reports valid/duplicate/invalid", async () => {
    const r = await api("POST", "/api/candidates/import/preview", { token: tokens.hr, body: { csv } });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.data.validCount, 2);
    assert.equal(r.json.data.duplicateCount, 1);
    assert.equal(r.json.data.invalidCount, 2);
  });
  it("commit imports valid rows and records import job", async () => {
    const r = await api("POST", "/api/candidates/import/commit", { token: tokens.hr, body: { csv } });
    assert.equal(r.status, 201, r.text);
    assert.equal(r.json.data.imported, 2);
    assert.ok(r.json.data.importJob.id);
    const search = await api("GET", "/api/candidates?search=Import%20One", { token: tokens.hr });
    assert.equal(search.json.total, 1);
    assert.equal(search.json.data[0].source, "csv_import");
  });
  it("export CSV and XLSX with correct content types", async () => {
    const csvRes = await api("GET", "/api/candidates/export?format=csv", { token: tokens.hr });
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get("content-type") || "", /text\/csv/);
    assert.match(csvRes.text, /candidate_code,full_name/);
    assert.match(csvRes.text, /Public Applicant/);
    const xlsxRes = await fetch(`${base}/api/candidates/export?format=xlsx`, {
      headers: { Authorization: `Bearer ${tokens.hr}` },
    });
    assert.equal(xlsxRes.status, 200);
    assert.match(xlsxRes.headers.get("content-type") || "", /spreadsheetml/);
    const buf = Buffer.from(await xlsxRes.arrayBuffer());
    assert.equal(buf.subarray(0, 2).toString(), "PK", "xlsx is a real zip/OOXML file");
    assert.ok(buf.length > 500);
  });
});

describe("documents + photo", () => {
  it("validates type and consent, uploads, downloads auth-checked", async () => {
    const badType = new FormData();
    badType.append("file", new Blob(["hello"], { type: "text/plain" }), "note.txt");
    badType.append("consentGiven", "true");
    const bad = await api("POST", `/api/candidates/${ids.publicCandidate}/documents`, {
      token: tokens.hr, raw: badType,
    });
    assert.equal(bad.status, 400, bad.text);

    const noConsent = new FormData();
    noConsent.append("file", new Blob(["%PDF-1.4 test"], { type: "application/pdf" }), "resume.pdf");
    const nc = await api("POST", `/api/candidates/${ids.publicCandidate}/documents`, {
      token: tokens.hr, raw: noConsent,
    });
    assert.equal(nc.status, 400);
    assert.match(nc.json.message, /consent/i);

    const good = new FormData();
    good.append("file", new Blob(["%PDF-1.4 test resume"], { type: "application/pdf" }), "resume.pdf");
    good.append("consentGiven", "true");
    good.append("documentType", "resume");
    const up = await api("POST", `/api/candidates/${ids.publicCandidate}/documents`, {
      token: tokens.hr, raw: good,
    });
    assert.equal(up.status, 201, up.text);
    ids.document = up.json.data.id;
    assert.equal(up.json.data.stored_path, undefined, "stored path not leaked");

    const dl = await fetch(`${base}/api/candidates/${ids.publicCandidate}/documents/${ids.document}/download`, {
      headers: { Authorization: `Bearer ${tokens.hr}` },
    });
    assert.equal(dl.status, 200);
    assert.match(await dl.text(), /PDF/);
    const forbidden = await api("GET",
      `/api/candidates/${ids.publicCandidate}/documents/${ids.document}/download`,
      { token: tokens.candidate });
    assert.equal(forbidden.status, 403);
    const noAuth = await api("GET", `/api/candidates/${ids.publicCandidate}/photo`);
    assert.equal(noAuth.status, 401, "photo not public anymore");
  });
});

describe("dashboard + reports + onboarding + audit", () => {
  it("overview has totals and charts; stats legacy keys present", async () => {
    const r = await api("GET", "/api/dashboard/overview", { token: tokens.hr });
    assert.equal(r.status, 200);
    assert.ok(r.json.data.totals.totalCandidates >= 4);
    assert.ok(Array.isArray(r.json.data.charts.funnelByStage));
    assert.equal(r.json.data.charts.funnelByStage.length, 14);
    assert.ok(Array.isArray(r.json.data.charts.departmentWise));
    const stats = await api("GET", "/api/dashboard/stats", { token: tokens.hr });
    for (const k of ["totalCandidates", "totalInterviews", "activeQuestions", "activeDomains"])
      assert.ok(k in stats.json.data, k);
    // Manager is scoped to own department.
    const mgr = await api("GET", "/api/dashboard/overview", { token: tokens.manager });
    assert.equal(mgr.json.data.filters.departmentId, ids.spinningDept);
  });
  it("reports json/csv/xlsx", async () => {
    const json = await api("GET", "/api/reports/candidates?format=json", { token: tokens.hr });
    assert.ok(json.json.total >= 4);
    const csv = await api("GET", "/api/reports/sources?format=csv", { token: tokens.hr });
    assert.match(csv.headers.get("content-type") || "", /text\/csv/);
    const monthly = await api("GET", "/api/reports/monthly-hiring", { token: tokens.hr });
    assert.ok(monthly.json.data.length >= 1);
    assert.equal((await api("GET", "/api/reports/nope", { token: tokens.hr })).status, 404);
  });
  it("onboarding from application + checklist update", async () => {
    await api("PATCH", `/api/applications/${ids.application}/stage`, {
      token: tokens.hr, body: { stage: "selected" },
    });
    const created = await api("POST", "/api/onboarding", {
      token: tokens.hr, body: { applicationId: ids.application, joiningDate: "2027-01-05" },
    });
    assert.equal(created.status, 201, created.text);
    ids.onboarding = created.json.data.id;
    assert.ok(created.json.data.checklist.length >= 5);
    const item = await api("PATCH", `/api/onboarding/${ids.onboarding}/checklist/documents`, {
      token: tokens.hr, body: { done: true },
    });
    assert.equal(item.json.data.checklist.find((i: any) => i.key === "documents").done, true);
  });
  it("audit logs recorded and readable by hr_admin", async () => {
    const r = await api("GET", "/api/audit-logs?pageSize=5", { token: tokens.hr });
    assert.equal(r.status, 200);
    assert.ok(r.json.total > 5);
    assert.ok(r.json.data[0].action);
  });
  it("notifications mark read", async () => {
    const list = await api("GET", "/api/notifications?unreadOnly=true", { token: tokens.hr });
    assert.ok(list.json.unreadCount >= 1);
    const first = list.json.data[0];
    const read = await api("PATCH", `/api/notifications/${first.id}/read`, { token: tokens.hr });
    assert.equal(read.json.data.is_read, true);
  });
});

describe("password reset flow", () => {
  it("forgot -> token (non-prod meta) -> reset -> login, reuse fails", async () => {
    const forgot = await api("POST", "/api/auth/forgot-password", {
      body: { email: "applicant1@example.local" },
    });
    assert.equal(forgot.status, 200);
    assert.match(forgot.json.message, /If an account exists/);
    const token = forgot.json.meta.resetToken;
    assert.ok(token, "non-production meta exposes token for local testing");
    assert.equal(forgot.json.meta.emailSent, false, "SMTP not configured, honestly reported");
    const reset = await api("POST", "/api/auth/reset-password", {
      body: { token, password: "NewPassword@2" },
    });
    assert.equal(reset.status, 200, reset.text);
    await login("applicant1@example.local", "NewPassword@2");
    const reuse = await api("POST", "/api/auth/reset-password", {
      body: { token, password: "Another@3" },
    });
    assert.equal(reuse.status, 400);
    // Unknown email: same generic message, no token.
    const unknown = await api("POST", "/api/auth/forgot-password", {
      body: { email: "nobody@example.local" },
    });
    assert.equal(unknown.json.meta.resetToken, undefined);
  });
});

describe("demo dataset seed (opt-in function)", () => {
  it("seeds ~150 labelled demo candidates with applications", async () => {
    await seedDemoData(() => undefined);
    const r = await query(
      `SELECT COUNT(*)::int AS c FROM candidates WHERE source='demo_seed' AND candidate_code LIKE 'DEMO-%' AND candidate_code <> 'DEMO-CANDIDATE'`
    );
    assert.ok(Number(r.rows[0].c) >= 150, `demo candidates=${r.rows[0].c}`);
    const dash = await api("GET", "/api/dashboard/overview", { token: tokens.hr });
    assert.ok(dash.json.data.totals.totalCandidates >= 150);
    assert.ok(dash.json.data.charts.applicationsOverTime.length > 10);
  });
});
