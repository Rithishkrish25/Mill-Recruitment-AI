import path from "path";
import pool, { query } from "../config/database.js";
import { hashPassword } from "../lib/auth.js";
import { runMigrations } from "./migrate.js";
import { DEPARTMENTS, QUESTIONS, QUESTION_CATEGORIES } from "./seedData.js";

/**
 * Seed (opt-in only: `npm run db:seed`).
 * Base seed: organization, departments (+ legacy domains mirror), job roles,
 * question categories + bank, vacancies, one demo user per role.
 * Demo password: SEED_ADMIN_PASSWORD env, else the documented demo default
 * "Demo@12345" (seed/demo only — change before any real deployment).
 * Large demo dataset (~150 candidates etc.) ONLY when SEED_DEMO_DATA=true.
 * All demo rows are labelled source='demo_seed' where the table has source.
 */

async function upsertDepartment(orgId: string, name: string, code: string): Promise<string> {
  const r = await query(
    `INSERT INTO departments (organization_id, name, code, description)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (name) DO UPDATE SET code=EXCLUDED.code, organization_id=EXCLUDED.organization_id
     RETURNING id`,
    [orgId, name, code, `${name} department`]
  );
  // Mirror into legacy domains so old domain-based flows keep working.
  await query(
    `INSERT INTO domains (name, description) VALUES ($1,$2)
     ON CONFLICT (name) DO UPDATE SET is_active=TRUE`,
    [name, `${name} department`]
  );
  return r.rows[0].id;
}

export async function seedBase(log: (m: string) => void = console.log) {
  const org = await query(
    `INSERT INTO organizations (name, code) VALUES ('Mill Recruitment AI','MILL')
     ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name RETURNING id`
  );
  const orgId = org.rows[0].id;

  const deptIds = new Map<string, string>();
  for (const d of DEPARTMENTS) deptIds.set(d.name, await upsertDepartment(orgId, d.name, d.code));

  const roleIds = new Map<string, string>();
  for (const d of DEPARTMENTS) {
    for (const roleName of d.roles) {
      const r = await query(
        `INSERT INTO job_roles (name, description, department_id, organization_id)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (name) DO UPDATE SET department_id=EXCLUDED.department_id, organization_id=EXCLUDED.organization_id
         RETURNING id`,
        [roleName, `${roleName} — ${d.name}`, deptIds.get(d.name), orgId]
      );
      roleIds.set(roleName, r.rows[0].id);
    }
  }

  const catIds = new Map<string, string>();
  for (const c of QUESTION_CATEGORIES) {
    const r = await query(
      `INSERT INTO question_categories (name) VALUES ($1)
       ON CONFLICT (name) DO UPDATE SET is_active=TRUE RETURNING id`,
      [c]
    );
    catIds.set(c, r.rows[0].id);
  }

  let qCount = 0;
  for (const q of QUESTIONS) {
    const deptId = deptIds.get(q.dept)!;
    const domain = await query(`SELECT id FROM domains WHERE name=$1`, [q.dept]);
    const firstRole = DEPARTMENTS.find((d) => d.name === q.dept)!.roles[0]!;
    const exists = await query(`SELECT id FROM questions WHERE question_text=$1`, [q.text]);
    const options = q.mcq
      ? q.mcq.options.map((t) => ({ text: t, correct: t === q.mcq!.correct }))
      : null;
    if (exists.rows.length) {
      await query(
        `UPDATE questions SET department_id=$1, domain_id=$2, job_role_id=$3, category_id=$4,
           category=$5, response_type=$6, options=$7, correct_option=$8,
           reference_concepts=$9, difficulty=$10, question_type='DOMAIN', is_active=TRUE, is_archived=FALSE
         WHERE id=$11`,
        [deptId, domain.rows[0]?.id ?? null, roleIds.get(firstRole), catIds.get(q.category),
         q.category, q.mcq ? "mcq" : "text", options ? JSON.stringify(options) : null,
         q.mcq?.correct ?? null, JSON.stringify(q.concepts), q.difficulty, exists.rows[0].id]
      );
    } else {
      await query(
        `INSERT INTO questions
           (domain_id, department_id, job_role_id, category_id, category, question_text,
            reference_answer, reference_concepts, max_marks, difficulty, question_type,
            response_type, options, correct_option, language)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,10,$9,'DOMAIN',$10,$11,$12,'en')`,
        [domain.rows[0]?.id ?? null, deptId, roleIds.get(firstRole), catIds.get(q.category),
         q.category, q.text, q.concepts.join(", "), JSON.stringify(q.concepts), q.difficulty,
         q.mcq ? "mcq" : "text", options ? JSON.stringify(options) : null, q.mcq?.correct ?? null]
      );
      qCount++;
    }
  }

  // Vacancies (~24, varied status/department/openings).
  const vacancySpecs: [string, string, number, string][] = [
    ["Spinning", "Ring Frame Operator", 12, "published"], ["Spinning", "Doffer", 8, "published"],
    ["Weaving", "Loom Operator", 10, "published"], ["Weaving", "Warping Operator", 4, "published"],
    ["Knitting", "Knitting Machine Operator", 6, "published"], ["Dyeing", "Dyeing Operator", 5, "published"],
    ["Dyeing", "Lab Assistant", 2, "draft"], ["Printing", "Printing Operator", 4, "published"],
    ["Processing", "Processing Operator", 6, "published"], ["Quality Control", "QC Inspector", 6, "published"],
    ["Quality Control", "Lab Technician", 3, "published"], ["Maintenance", "Maintenance Fitter", 4, "published"],
    ["Electrical", "Electrician", 3, "published"], ["Mechanical", "Mechanical Technician", 3, "closed"],
    ["Packing", "Packing Operator", 15, "published"], ["Production", "Shift Incharge", 3, "published"],
    ["Production", "Production Supervisor", 2, "published"], ["Stores", "Store Keeper", 2, "published"],
    ["HR", "Recruiter", 1, "published"], ["Administration", "Office Assistant", 2, "draft"],
    ["Accounts", "Accounts Assistant", 2, "published"], ["Security", "Security Guard", 8, "published"],
    ["Logistics", "Forklift Operator", 3, "published"], ["Logistics", "Dispatch Supervisor", 1, "on_hold"],
  ];
  for (const [dept, role, openings, status] of vacancySpecs) {
    const code = `VAC-${DEPARTMENTS.find((d) => d.name === dept)!.code}-${role.replace(/[^A-Z]/gi, "").slice(0, 6).toUpperCase()}`;
    await query(
      `INSERT INTO vacancies
         (organization_id, department_id, job_role_id, title, code, description, location,
          employment_type, shift, openings, experience_min, experience_max, salary_min, salary_max,
          qualification, skills, status, published_at)
       VALUES ($1,$2,$3,$4,$5,$6,'Tamil Nadu','full_time','Rotational shift',$7,0,5,14000,26000,
               '10th / ITI / Diploma (role based)',$8,$9,$10)
       ON CONFLICT (code) DO UPDATE SET status=EXCLUDED.status, openings=EXCLUDED.openings`,
      [orgId, deptIds.get(dept), roleIds.get(role), role, code,
       `${role} vacancy in ${dept} department.`, openings,
       JSON.stringify([dept, "shift work", "team work"]), status,
       status === "published" ? new Date().toISOString() : null]
    );
  }

  // Demo users, one per role.
  const password = process.env.SEED_ADMIN_PASSWORD || "Demo@12345";
  const users: [string, string, string, string | null][] = [
    ["Super Admin", "admin@mill.local", "super_admin", null],
    ["HR Admin", "hr.admin@mill.local", "hr_admin", deptIds.get("HR")!],
    ["HR Executive", "hr.exec@mill.local", "hr_executive", deptIds.get("HR")!],
    ["Spinning Manager", "manager.spinning@mill.local", "department_manager", deptIds.get("Spinning")!],
    ["Interviewer", "interviewer@mill.local", "interviewer", deptIds.get("Spinning")!],
    ["Demo Candidate", "candidate@mill.local", "candidate", null],
  ];
  const userIds = new Map<string, string>();
  for (const [name, email, role, deptId] of users) {
    const r = await query(
      `INSERT INTO users (name, email, password_hash, role, department_id)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (email) DO UPDATE SET role=EXCLUDED.role, department_id=EXCLUDED.department_id, is_active=TRUE
       RETURNING id`,
      [name, email, hashPassword(password), role, deptId]
    );
    userIds.set(email, r.rows[0].id);
  }
  // Link demo candidate user to a labelled demo candidate record.
  const candUserId = userIds.get("candidate@mill.local")!;
  let cand = await query(`SELECT id FROM candidates WHERE candidate_code='DEMO-CANDIDATE'`);
  if (!cand.rows.length) {
    cand = await query(
      `INSERT INTO candidates (candidate_code, full_name, phone, email, source, user_id, preferred_department_id, current_stage)
       VALUES ('DEMO-CANDIDATE','Demo Candidate','9000000001','candidate@mill.local','demo_seed',$1,$2,'applied')
       RETURNING id`,
      [candUserId, deptIds.get("Spinning")]
    );
  }
  await query(`UPDATE candidates SET user_id=$1 WHERE id=$2`, [candUserId, cand.rows[0].id]);
  await query(`UPDATE users SET candidate_id=$1 WHERE id=$2`, [cand.rows[0].id, candUserId]);
  await query(`UPDATE departments SET manager_id=$1 WHERE id=$2`,
    [userIds.get("manager.spinning@mill.local"), deptIds.get("Spinning")]);

  log(`Seed base done: ${DEPARTMENTS.length} departments, ${roleIds.size} job roles, ` +
      `${QUESTIONS.length} questions (${qCount} new), ${vacancySpecs.length} vacancies, ${users.length} demo users.`);
  return { orgId, deptIds, roleIds, userIds };
}

/* ---------------- demo dataset (opt-in) ---------------- */
const FIRST = ["Arun","Kumar","Priya","Divya","Ramesh","Suresh","Anitha","Kavitha","Mohan","Rajesh","Deepa","Vijay","Saranya","Karthik","Meena","Prakash","Revathi","Selvam","Nithya","Bala"];
const LAST = ["Murugan","Raj","Devi","Kumar","Selvi","Rajan","Mani","Krishnan","Vel","Anand","Sankar","Palani","Ravi","Chandran","Moorthy"];
const DISTRICTS = ["Virudhunagar","Madurai","Theni","Dindigul","Tirunelveli","Coimbatore","Erode","Salem"];
const STAGE_FLOW = ["applied","application_review","shortlisted","round1_pending","round1_completed","round2_pending","round2_completed","hr_review","selected","offer_released","offer_accepted","joined","rejected","on_hold"];

export async function seedDemoData(log: (m: string) => void = console.log) {
  const existing = await query(
    `SELECT COUNT(*)::int AS c FROM candidates WHERE source='demo_seed' AND candidate_code LIKE 'DEMO-%' AND candidate_code <> 'DEMO-CANDIDATE'`
  );
  if (Number(existing.rows[0].c) >= 150) {
    log("Demo data already present (>=150 demo candidates), skipping.");
    return;
  }
  const depts = (await query(`SELECT id, name FROM departments ORDER BY name`)).rows;
  const vacancies = (await query(`SELECT id, department_id, job_role_id, title FROM vacancies WHERE status='published'`)).rows;
  if (!depts.length || !vacancies.length) throw new Error("Run base seed before demo data");
  // Deterministic pseudo-random so re-runs are stable.
  let seed = 42;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)]!;

  let created = 0;
  for (let i = 1; i <= 150; i++) {
    const code = `DEMO-${String(i).padStart(4, "0")}`;
    const exists = await query(`SELECT id FROM candidates WHERE candidate_code=$1`, [code]);
    if (exists.rows.length) continue;
    const vacancy = pick(vacancies);
    const stage = STAGE_FLOW[Math.floor(rnd() * STAGE_FLOW.length)]!;
    const daysAgo = Math.floor(rnd() * 90);
    const createdAt = new Date(Date.now() - daysAgo * 86400000).toISOString();
    const name = `${pick(FIRST)} ${pick(LAST)}`;
    const education = pick(["10th","12th","ITI","Diploma","B.Sc","B.Tech"]);
    const cand = await query(
      `INSERT INTO candidates
         (candidate_code, full_name, age, gender, phone, email, district, state, pin_code,
          education, qualification, experience_years, previous_company, previous_designation,
          skills, preferred_department_id, expected_salary, notice_period, availability,
          languages, shift_willingness, relocation_willing, consent_data_processing,
          status, source, current_stage, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'Tamil Nadu',$8,$9,$19,$10,$11,$12,$13,$14,$15,'15 days','Immediate',
               $16,'Yes - rotational',TRUE,TRUE,'active','demo_seed',$17,$18,$20)
       RETURNING id`,
      [
        code, name, 19 + Math.floor(rnd() * 25), rnd() > 0.5 ? "Male" : "Female",
        `98${String(10000000 + i * 137).slice(0, 8)}`, `demo${i}@example.local`,
        pick(DISTRICTS), `626${100 + (i % 50)}`,
        education,
        Math.floor(rnd() * 12), pick(["ABC Textiles","Sri Mills","Kongu Spinners","Fresh"]),
        vacancy.title, JSON.stringify(["machine operation", "shift work", "quality check"]),
        vacancy.department_id, 14000 + Math.floor(rnd() * 16000),
        JSON.stringify(["Tamil", "English"]), stage, createdAt, education, createdAt,
      ]
    );
    const candidateId = cand.rows[0].id;
    const app = await query(
      `INSERT INTO applications (candidate_id, vacancy_id, department_id, job_role_id, stage, source, applied_at, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,'demo_seed',$6,$7,$8) RETURNING id`,
      [candidateId, vacancy.id, vacancy.department_id, vacancy.job_role_id, stage, createdAt, createdAt, createdAt]
    );
    await query(
      `INSERT INTO candidate_status_history (candidate_id, application_id, from_stage, to_stage, note, created_at)
       VALUES ($1,$2,NULL,'applied','Demo seed application',$3), ($5,$6,'applied',$4,'Demo seed stage',$7)`,
      [candidateId, app.rows[0].id, createdAt, stage, candidateId, app.rows[0].id, createdAt]
    );
    // Interviews for candidates past round stages.
    const stageIdx = STAGE_FLOW.indexOf(stage);
    if (stageIdx >= 3 && stage !== "rejected") {
      const domain = await query(
        `SELECT d.id FROM domains d JOIN departments dep ON dep.name=d.name WHERE dep.id=$1`,
        [vacancy.department_id]
      );
      const interview = await query(
        `INSERT INTO interviews (candidate_id, job_role_id, domain_id, department_id, application_id, status, scheduled_at, mode, location, started_at, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'in_person','Mill HR office',$8,$9) RETURNING id`,
        [candidateId, vacancy.job_role_id, domain.rows[0]?.id ?? null, vacancy.department_id,
         app.rows[0].id, stageIdx >= 6 ? "completed" : "in_progress",
         new Date(Date.now() + (Math.floor(rnd() * 10) - 3) * 86400000).toISOString(), createdAt, createdAt]
      );
      await query(
        `INSERT INTO interview_rounds (interview_id, round_number, round_type, status, completed_at)
         VALUES ($1,1,'Basic Information',$2,$4),
                ($6,2,'Technical Interview',$3,$5)`,
        [interview.rows[0].id, stageIdx >= 4 ? "completed" : "pending", stageIdx >= 6 ? "completed" : "pending",
         stageIdx >= 4 ? new Date().toISOString() : null, stageIdx >= 6 ? new Date().toISOString() : null, interview.rows[0].id]
      );
    }
    if (stage === "joined" || stage === "offer_accepted") {
      await query(
        `INSERT INTO onboarding_records (candidate_id, application_id, department_id, job_role_id, joining_date, status, checklist)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (application_id) DO NOTHING`,
        [candidateId, app.rows[0].id, vacancy.department_id, vacancy.job_role_id,
         new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
         stage === "joined" ? "joined" : "in_progress",
         JSON.stringify([
           { key: "documents", label: "Documents verified", done: true },
           { key: "medical", label: "Medical fitness", done: stage === "joined" },
           { key: "bank", label: "Bank account / payroll", done: false },
           { key: "pf_esi", label: "PF / ESI registration", done: false },
           { key: "id_card", label: "ID card issued", done: false },
           { key: "induction", label: "Safety induction", done: false },
         ])]
      );
    }
    created++;
  }
  log(`Demo data seeded: ${created} demo candidates with applications/interviews (source='demo_seed').`);
}

export async function seedAll(log: (m: string) => void = console.log) {
  await seedBase(log);
  if (process.env.SEED_DEMO_DATA === "true") await seedDemoData(log);
  else log("SEED_DEMO_DATA not true: skipping large demo dataset.");
}

const isMain = process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]));
if (isMain) {
  (async () => {
    await runMigrations();
    await seedAll();
    console.log("Seed complete.");
    await pool.end();
  })().catch(async (e) => { console.error(e); await pool.end().catch(() => undefined); process.exit(1); });
}
