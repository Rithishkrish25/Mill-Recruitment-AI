/* Clearly-labelled demo engine.
   Used ONLY when no backend is configured/reachable (or VITE_DEMO_MODE=true).
   Generates a real-scale sample dataset in code, persists mutations to
   localStorage, and answers the same API contract the real backend exposes.
   Nothing here is real mill data. */
import type { Rec } from "../lib/core";
import { STAGES, stageLabel } from "../lib/core";

const KEY = "mrai-demo-v2";
let seed = 20261217;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)];
const ri = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
const uid = (p: string) => `${p}-${Math.random().toString(36).slice(2, 9)}`;
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(ri(8, 18), ri(0, 59), 0, 0); return d.toISOString(); };
const daysAhead = (n: number) => daysAgo(-n);

export const DEMO_ACCOUNTS = [
  { label: "HR Admin (demo)", email: "hr@demo.millrecruitment.ai", password: "demo123", role: "hr_admin" },
  { label: "Super Admin (demo)", email: "admin@demo.millrecruitment.ai", password: "demo123", role: "super_admin" },
  { label: "Candidate (demo)", email: "candidate@demo.millrecruitment.ai", password: "demo123", role: "candidate" },
];

const DEPT_DEFS: [string, string, string[]][] = [
  ["Spinning", "SPN", ["Ring frame", "Doffing", "Yarn count", "Machine care"]],
  ["Weaving", "WVG", ["Air-jet loom", "Warp setting", "Fault finding", "Loom tuning"]],
  ["Winding", "WND", ["Auto-coner", "Splicing", "Cone quality", "Package handling"]],
  ["Warping & Sizing", "WPS", ["Warping", "Size recipe", "Beam handling", "Tension control"]],
  ["Processing", "PRC", ["Bleaching", "Dyeing process", "Chemical handling", "Shade control"]],
  ["Dyeing", "DYE", ["Colour matching", "Recipe setting", "Lab dip", "Fastness testing"]],
  ["Finishing", "FIN", ["Stenter", "Calendaring", "Fabric feel", "Packing"]],
  ["Quality Assurance", "QA", ["Fabric inspection", "4-point system", "Shade matching", "Reporting"]],
  ["Maintenance", "MNT", ["Preventive maintenance", "Breakdown response", "Machine erection", "Spares"]],
  ["Electrical", "ELC", ["Motor drives", "PLC basics", "Panel wiring", "Energy saving"]],
  ["Mechanical", "MEC", ["Fitting", "Welding", "Gearbox repair", "Alignment"]],
  ["Garmenting", "GRM", ["Sewing", "Cutting", "Pattern making", "Line balancing"]],
  ["Stores & Inventory", "STR", ["Inventory", "ERP entry", "Material issue", "Stock audit"]],
  ["Dispatch & Logistics", "DSP", ["Dispatch planning", "Loading", "Documentation", "Transport"]],
  ["Human Resources", "HR", ["Bulk hiring", "Onboarding", "Attendance", "Compliance"]],
  ["Finance & Accounts", "FIN2", ["Tally", "GST filing", "Payroll", "Costing"]],
  ["Safety & Compliance", "SAF", ["Safety audit", "PPE training", "Fire safety", "ISO documentation"]],
];
const MANAGERS = ["K. Murugan", "S. Revathi", "P. Chandran", "M. Anitha", "R. Selvaraj", "D. Priya", "V. Karthik", "N. Lakshmi", "T. Ganesan", "A. Farhana", "J. Immanuel", "B. Shanthi", "C. Ravi", "H. Deepa", "G. Manikandan", "F. Josephine", "E. Saravanan"];
const ROLE_DEFS: [string, number][] = [
  ["Spinning Operator", 0], ["Shift Supervisor — Spinning", 0], ["Loom Technician", 1], ["Weaving Supervisor", 1],
  ["Winding Operator", 2], ["Warping Operator", 3], ["Processing Operator", 4], ["Dyeing Master", 5],
  ["Finishing Operator", 6], ["Quality Inspector", 7], ["Quality Supervisor", 7], ["Maintenance Fitter", 8],
  ["Maintenance Electrician", 9], ["Mechanical Technician", 10], ["Sewing Operator", 11], ["Store Keeper", 12],
  ["Dispatch Executive", 13], ["HR Executive — Recruitment", 14], ["Accounts Executive", 15], ["Safety Officer", 16],
  ["Ring Frame Doffer", 0], ["Auto-coner Operator", 2], ["Lab Technician", 7], ["Boiler Operator", 8],
];
const FIRST_M = ["Arun", "Karthik", "Suresh", "Vignesh", "Rajesh", "Mohan", "Prakash", "Deepak", "Saravanan", "Manikandan", "Ramesh", "Anand", "Vijay", "Kumar", "Selvam", "Murugan", "Ashok", "Bala", "Gopi", "Naveen"];
const FIRST_F = ["Priya", "Kavitha", "Divya", "Anitha", "Meena", "Revathi", "Lakshmi", "Shanthi", "Deepa", "Farhana", "Keerthana", "Nithya", "Sangeetha", "Vimala", "Rani", "Chitra", "Padma", "Jothi", "Malathi", "Sujatha"];
const LAST = ["Kumar", "Raj", "Murugan", "Selvi", "Babu", "Kannan", "Devi", "Rani", "Chandran", "Vel", "Anand", "Shankar", "Priya", "Nathan", "Ganesan", "Rajan", "Mani", "Karthik", "Lakshmi", "Durai"];
const EDU = ["SSLC", "Higher Secondary", "ITI — Fitter", "ITI — Electrician", "ITI — Weaver", "Diploma — Textile", "Diploma — EEE", "Diploma — Mechanical", "B.Sc — Textile", "B.E — Mechanical", "B.Com", "MBA — HR"];
const SOURCES = ["Job page", "Walk-in", "Referral", "AI Interview", "Campus", "Job portal", "Village camp"];
const CITIES = ["Srivilliputhur", "Virudhunagar", "Madurai", "Tirunelveli", "Kovilpatti", "Sankarankovil", "Aruppukottai", "Theni", "Dindigul"];
const COMPANIES = ["Sri Textiles", "Vijay Spinners", "Amman Mills", "Kaveri Fabrics", "New Bharat Textiles", "Sree Ganesh Mills", "Own tailoring unit", "—"];

function buildStore(): Rec {
  seed = 20261217;
  const departments = DEPT_DEFS.map(([name, code], i) => ({
    id: `dept-${i + 1}`, name, code, managerName: MANAGERS[i], manager: MANAGERS[i],
    description: `${name} department — production, quality and shift operations.`,
    headcountTarget: ri(24, 180), status: "active", isActive: true, createdAt: daysAgo(300),
  }));
  const jobRoles = ROLE_DEFS.map(([title, di], i) => ({
    id: `role-${i + 1}`, title, name: title, departmentId: departments[di].id,
    departmentName: departments[di].name, status: "active", createdAt: daysAgo(280),
  }));
  const vacancies = ROLE_DEFS.map(([title, di], i) => {
    const dept = departments[di];
    const openings = [12, 2, 6, 2, 15, 4, 5, 1, 6, 4, 2, 3, 3, 4, 20, 2, 2, 2, 1, 1, 10, 8, 2, 2][i];
    const senior = /Supervisor|Master|Officer|Executive/.test(title);
    return {
      id: `vac-${i + 1}`, title, jobRoleId: jobRoles[i].id, departmentId: dept.id, departmentName: dept.name,
      location: "Textile cluster, Tamil Nadu", employmentType: "Full-time",
      shift: senior ? "General shift" : "Rotational shift",
      experienceMin: senior ? 3 : i % 3, experienceMax: senior ? 8 : 5,
      salaryMin: senior ? 28000 : 16000 + (i % 5) * 1500, salaryMax: senior ? 45000 : 24000 + (i % 5) * 2000,
      openings, filled: 0, status: i === 7 ? "on_hold" : i === 18 ? "draft" : "published",
      description: `We are hiring a ${title} for our ${dept.name} department. You will work with an experienced shift team, follow safety and quality standards, and grow with regular skill training.`,
      responsibilities: `Run assigned machines/processes to target, record production and quality readings, report faults early, keep the work area clean and safe.`,
      requirements: `Relevant mill experience preferred. Willing to work ${senior ? "general" : "rotational"} shifts. Tamil speaking; basic English reading is a plus.`,
      skills: DEPT_DEFS[di][2], closingDate: daysAhead(ri(10, 45)), createdAt: daysAgo(ri(5, 60)),
    };
  });
  const stageWeights: [string, number][] = [["applied", 22], ["application_review", 14], ["shortlisted", 12], ["round1_pending", 10], ["round1_completed", 9], ["round2_pending", 8], ["round2_completed", 6], ["hr_review", 5], ["selected", 4], ["rejected", 6], ["on_hold", 3], ["offer_released", 3], ["offer_accepted", 2], ["joined", 4]];
  const stageBag = stageWeights.flatMap(([s, w]) => Array(w).fill(s) as string[]);
  const candidates: Rec[] = []; const applications: Rec[] = []; const interviews: Rec[] = []; const onboarding: Rec[] = [];
  const usedPhones = new Set<string>();
  for (let i = 0; i < 150; i++) {
    const female = rnd() < 0.42;
    const name = `${pick(female ? FIRST_F : FIRST_M)} ${pick(LAST)}`;
    let phone: string; do { phone = String(pick([6, 7, 8, 9])) + String(ri(100000000, 999999999)); } while (usedPhones.has(phone));
    usedPhones.add(phone);
    const vac = vacancies[i % vacancies.length === 0 ? ri(0, 23) : Math.floor(Math.pow(rnd(), 1.4) * vacancies.length)];
    const dept = departments.find((d) => d.id === vac.departmentId)!;
    const exp = pick([0, 0, 1, 1, 2, 2, 3, 3, 4, 5, 6, 8, 10]);
    const stage = stageBag[Math.floor(rnd() * stageBag.length)];
    const appliedDays = ri(0, 89);
    const score = Math.min(97, Math.max(38, 52 + exp * 3 + ri(-12, 26)));
    const cid = `cand-${1001 + i}`;
    const cand: Rec = {
      id: cid, candidateCode: `CAN-${1001 + i}`, fullName: name, name, phone,
      email: `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.in`,
      age: ri(19, 44), gender: female ? "Female" : "Male", bloodGroup: pick(["O+", "B+", "A+", "AB+", "O-", "B-"]),
      address: `${ri(2, 180)}, ${pick(["Mill Road", "Bazaar Street", "North Street", "Temple Street", "Station Road"])}`,
      city: pick(CITIES), education: pick(EDU), experienceYears: exp,
      previousCompany: exp ? pick(COMPANIES.slice(0, 6)) : "", currentCompany: exp ? pick(COMPANIES) : "",
      skills: DEPT_DEFS[departments.indexOf(dept)][2].slice(0, ri(2, 4)),
      departmentId: dept.id, departmentName: dept.name, vacancyId: vac.id, appliedRole: vac.title,
      source: pick(SOURCES), status: stage, stage, score, matchScore: score,
      expectedSalary: 16000 + exp * 1800 + ri(0, 4000), noticePeriod: pick(["Immediate", "7 days", "15 days", "30 days"]),
      shiftPreference: pick(["Rotational", "General", "Night ok", "Any"]), languages: pick(["Tamil", "Tamil, English", "Tamil, Hindi"]),
      photoUrl: null, documents: i % 3 === 0 ? [{ id: uid("doc"), name: "Aadhaar-copy.pdf", type: "ID proof", size: ri(80, 400) * 1024, uploadedAt: daysAgo(appliedDays) }] : [],
      consent: true, createdAt: daysAgo(appliedDays), updatedAt: daysAgo(Math.max(0, appliedDays - ri(0, 10))),
    };
    candidates.push(cand);
    const appId = `app-${2001 + i}`;
    const stageIdx = STAGES.indexOf(stage as typeof STAGES[number]);
    applications.push({
      id: appId, candidateId: cid, candidateName: name, vacancyId: vac.id, vacancyTitle: vac.title,
      departmentId: dept.id, departmentName: dept.name, stage, status: stage, score,
      source: cand.source, appliedAt: cand.createdAt, createdAt: cand.createdAt, updatedAt: cand.updatedAt,
      history: STAGES.slice(0, Math.max(1, Math.min(stageIdx + 1, 9))).map((s, j) => ({
        stage: s, at: daysAgo(Math.max(0, appliedDays - j * 2)), by: "HR Team", note: j === 0 ? "Application received" : `Moved to ${stageLabel(s)}`,
      })),
    });
    if (stageIdx >= 3 && stage !== "rejected") {
      interviews.push({
        id: `int-${3001 + i}`, candidateId: cid, candidateName: name, applicationId: appId,
        vacancyId: vac.id, vacancyTitle: vac.title, departmentId: dept.id, departmentName: dept.name,
        interviewerName: pick(["S. Revathi", "M. Anitha", "D. Priya", "V. Karthik", "A. Farhana"]),
        scheduledAt: stageIdx >= 4 ? daysAgo(ri(1, 20)) : daysAhead(ri(1, 7)),
        mode: pick(["In person", "Phone", "Video"]), location: "HR office, Main gate",
        status: stageIdx >= 4 ? "completed" : "scheduled", round: stageIdx >= 5 ? 2 : 1,
        score: stageIdx >= 4 ? score : null, recommendation: stageIdx >= 6 ? (score >= 70 ? "Recommended" : "Hold") : "",
        notes: stageIdx >= 4 ? "Answered in Tamil confidently. Shift readiness confirmed." : "",
        createdAt: daysAgo(appliedDays),
      });
    }
    if (["selected", "offer_released", "offer_accepted", "joined"].includes(stage)) {
      onboarding.push({
        id: `onb-${4001 + i}`, candidateId: cid, candidateName: name, applicationId: appId,
        vacancyTitle: vac.title, departmentName: dept.name,
        offerStatus: stage === "selected" ? "pending" : "released",
        offerDate: stage === "selected" ? null : daysAgo(ri(2, 12)),
        joiningDate: ["offer_accepted", "joined"].includes(stage) ? daysAhead(ri(-3, 10)) : null,
        status: stage === "joined" ? "joined" : stage === "offer_accepted" ? "joining_scheduled" : "offer_stage",
        buddy: pick(MANAGERS), inductionAt: stage === "joined" ? daysAgo(ri(0, 3)) : null,
        checklist: ["Aadhaar & PAN copy", "Bank account details", "Medical fitness", "PF / ESI form", "Uniform & ID card", "Safety induction"].map((label, j) => ({ label, done: stage === "joined" ? true : j < ri(0, 4) })),
        createdAt: daysAgo(ri(1, 15)),
      });
    }
  }
  // demo candidate account owns the first candidate so /candidate has real demo content
  candidates[0] = { ...candidates[0], fullName: "Arun Kumar", name: "Arun Kumar", email: "candidate@demo.millrecruitment.ai" };
  applications[0] = { ...applications[0], candidateName: "Arun Kumar", stage: "round2_pending", status: "round2_pending" };
  candidates[0].stage = "round2_pending"; candidates[0].status = "round2_pending";

  const qDefs: [string, string, string, string, string][] = [
    ["General", "introduction", "easy", "Tell us about yourself and the work you have done so far.", "உங்களைப் பற்றியும் இதுவரை செய்த வேலையைப் பற்றியும் சொல்லுங்கள்."],
    ["General", "availability", "easy", "Are you comfortable working in rotational shifts, including night shift?", "இரவு ஷிப்ட் உட்பட சுழற்சி ஷிப்டில் வேலை செய்ய வசதியாக இருக்குமா?"],
    ["Safety", "safety", "medium", "What safety steps do you follow before touching a running machine?", "ஓடும் இயந்திரத்தைத் தொடுவதற்கு முன் என்ன பாதுகாப்பு நடவடிக்கைகளைப் பின்பற்றுவீர்கள்?"],
    ["Spinning", "technical", "medium", "What do you check first when yarn breaks again and again on a ring frame?", "ரிங் ஃபிரேமில் நூல் திரும்பத் திரும்ப அறுந்தால் முதலில் என்ன சோதிப்பீர்கள்?"],
    ["Spinning", "technical", "hard", "How does count change affect draft and twist settings?", "கவுண்ட் மாறினால் டிராஃப்ட் மற்றும் ட்விஸ்ட் அமைப்புகளில் என்ன மாற்றம் வரும்?"],
    ["Weaving", "technical", "medium", "How do you find the reason for a warp stop on an air-jet loom?", "ஏர்-ஜெட் தறியில் வார்ப் நிறுத்தத்திற்கான காரணத்தை எப்படிக் கண்டுபிடிப்பீர்கள்?"],
    ["Weaving", "technical", "hard", "What causes weft bars and how do you correct them?", "வெஃப்ட் பார் ஏன் வருகிறது, அதை எப்படி சரிசெய்வீர்கள்?"],
    ["Quality Assurance", "technical", "medium", "How do you grade a fabric defect and record it?", "துணி குறையை எப்படி மதிப்பிட்டு பதிவு செய்வீர்கள்?"],
    ["Quality Assurance", "technical", "easy", "What is the 4-point inspection system?", "4-பாயிண்ட் ஆய்வு முறை என்றால் என்ன?"],
    ["Winding", "technical", "easy", "What makes a good cone package?", "நல்ல கோன் பேக்கேஜ் என்றால் என்ன?"],
    ["Maintenance", "technical", "medium", "How do you plan preventive maintenance for a shift?", "ஒரு ஷிப்டிற்கு தடுப்பு பராமரிப்பை எப்படி திட்டமிடுவீர்கள்?"],
    ["Electrical", "technical", "hard", "A motor trips repeatedly on overload. What is your fault-finding order?", "மோட்டார் அடிக்கடி ஓவர்லோடில் டிரிப் ஆனால் எந்த வரிசையில் குறையைக் கண்டுபிடிப்பீர்கள்?"],
    ["Dyeing", "technical", "medium", "How do you match a shade to the buyer standard?", "வாங்குபவர் தரத்திற்கு ஷேடை எப்படி பொருத்துவீர்கள்?"],
    ["Human Resources", "behavioural", "medium", "How do you handle a worker who is absent repeatedly?", "அடிக்கடி விடுப்பு எடுக்கும் தொழிலாளியை எப்படி கையாளுவீர்கள்?"],
    ["General", "behavioural", "easy", "Why do you want to join this mill?", "இந்த மில்லில் ஏன் சேர விரும்புகிறீர்கள்?"],
    ["General", "availability", "easy", "When can you join if selected?", "தேர்வானால் எப்போது வேலையில் சேர முடியும்?"],
  ];
  const questions: Rec[] = [];
  qDefs.forEach(([deptName, category, difficulty, en, ta], i) => {
    const dept = departments.find((d) => d.name === deptName);
    questions.push({
      id: `q-${i + 1}`, text: en, questionText: en, textTamil: ta, question_text_tamil: ta,
      category, departmentId: dept?.id ?? null, departmentName: deptName, difficulty,
      type: i % 4 === 3 ? "mcq" : "voice", round: category === "introduction" || category === "availability" ? 1 : 2,
      options: i % 4 === 3 ? ["Stop the machine and inform supervisor", "Continue and watch", "Ignore it", "Ask a co-worker to fix it"] : [],
      correctOption: i % 4 === 3 ? 0 : null, expectedAnswer: "Clear, practical answer with safety first.",
      status: "active", isActive: true, createdAt: daysAgo(120 - i),
    });
  });
  DEPT_DEFS.forEach(([name], i) => {
    const dept = departments[i];
    questions.push({
      id: `q-dept-${i + 1}`, text: `What are the most important quality checks in the ${name} department?`,
      questionText: `What are the most important quality checks in the ${name} department?`,
      textTamil: `${name} பிரிவில் மிக முக்கியமான தர சோதனைகள் என்ன?`, question_text_tamil: `${name} பிரிவில் மிக முக்கியமான தர சோதனைகள் என்ன?`,
      category: "technical", departmentId: dept.id, departmentName: name, difficulty: "medium",
      type: "voice", round: 2, options: [], correctOption: null,
      expectedAnswer: "Names department-specific checks in order.", status: "active", isActive: true, createdAt: daysAgo(90),
    });
    questions.push({
      id: `q-mcq-${i + 1}`, text: `Before starting work in ${name}, what must you wear/check first?`,
      questionText: `Before starting work in ${name}, what must you wear/check first?`,
      textTamil: `${name} பிரிவில் வேலை தொடங்கும் முன் முதலில் என்ன அணிய/சோதிக்க வேண்டும்?`,
      question_text_tamil: `${name} பிரிவில் வேலை தொடங்கும் முன் முதலில் என்ன அணிய/சோதிக்க வேண்டும்?`,
      category: "safety", departmentId: dept.id, departmentName: name, difficulty: "easy",
      type: "mcq", round: 2, options: ["PPE and machine guard", "Only gloves", "Nothing special", "Mobile phone"],
      correctOption: 0, expectedAnswer: "PPE and machine guard.", status: "active", isActive: true, createdAt: daysAgo(90),
    });
  });

  const users: Rec[] = [
    { id: "user-1", name: "Demo HR Admin", email: "hr@demo.millrecruitment.ai", password: "demo123", role: "hr_admin", departmentName: "Human Resources", status: "active", lastLoginAt: daysAgo(0) },
    { id: "user-2", name: "Demo Super Admin", email: "admin@demo.millrecruitment.ai", password: "demo123", role: "super_admin", departmentName: "Management", status: "active", lastLoginAt: daysAgo(1) },
    { id: "user-3", name: "Arun Kumar", email: "candidate@demo.millrecruitment.ai", password: "demo123", role: "candidate", candidateId: candidates[0].id, status: "active", lastLoginAt: daysAgo(0) },
    ...MANAGERS.slice(0, 6).map((n, i) => ({
      id: `user-${4 + i}`, name: n, email: `${n.toLowerCase().replace(/[^a-z]+/g, ".")}@demo.millrecruitment.ai`,
      password: "demo123", role: i < 2 ? "hr_executive" : i < 4 ? "department_manager" : "interviewer",
      departmentName: departments[i * 2].name, status: "active", lastLoginAt: daysAgo(ri(0, 9)),
    })),
  ];
  const notifications: Rec[] = [
    ["New applications", "12 candidates applied in the last 24 hours (demo).", "application"],
    ["Round 2 pending", "8 candidates are waiting for Round 2 scheduling (demo).", "interview"],
    ["Vacancy closing soon", "Spinning Operator vacancy closes in 5 days (demo).", "vacancy"],
    ["Offer accepted", "A candidate accepted the offer for Winding Operator (demo).", "offer"],
    ["Joining today", "2 candidates are joining today (demo).", "onboarding"],
    ["Interview reminder", "3 interviews are scheduled tomorrow (demo).", "interview"],
  ].map(([title, message, type], i) => ({ id: `notif-${i + 1}`, title, message, type, read: i > 2, isRead: i > 2, createdAt: daysAgo(i), link: "/admin" }));
  const auditLogs: Rec[] = Array.from({ length: 30 }, (_, i) => ({
    id: `audit-${i + 1}`, actor: pick(users.slice(0, 2).concat(users.slice(3))).name,
    action: pick(["candidate.stage_changed", "vacancy.published", "interview.scheduled", "question.updated", "candidate.imported", "offer.released", "user.created"]),
    entity: pick(["Candidate", "Vacancy", "Interview", "Question", "User"]),
    details: "Demo audit entry", createdAt: daysAgo(ri(0, 30)),
  })).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  return { departments, jobRoles, vacancies, candidates, applications, interviews, questions, users, notifications, onboarding, auditLogs, roundAnswers: [], round2: {} };
}

let store: Rec | null = null;
export function demoStore(): Rec {
  if (store) return store;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { store = JSON.parse(raw) as Rec; return store; }
  } catch { /* regenerate */ }
  store = buildStore(); save(); return store;
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* quota */ } }
export function resetDemo() { try { localStorage.removeItem(KEY); } catch { /* noop */ } store = null; demoStore(); }

export class DemoError extends Error { status: number; extra: Rec; constructor(status: number, message: string, extra: Rec = {}) { super(message); this.status = status; this.extra = extra; } }

const pubUser = (u: Rec) => { const rest = { ...u }; delete rest.password; return rest; };
function audit(action: string, entity: string, details = "") {
  const s = demoStore();
  s.auditLogs.unshift({ id: uid("audit"), actor: "Demo user", action, entity, details, createdAt: new Date().toISOString() });
}
function notify(title: string, message: string, type = "system") {
  demoStore().notifications.unshift({ id: uid("notif"), title, message, type, read: false, isRead: false, createdAt: new Date().toISOString(), link: "/admin" });
}
const vacOut = (s: Rec, v: Rec) => ({
  ...v,
  applicationsCount: s.applications.filter((a: Rec) => a.vacancyId === v.id).length,
  filled: s.applications.filter((a: Rec) => a.vacancyId === v.id && ["offer_accepted", "joined"].includes(a.stage)).length,
});
const candOut = (s: Rec, c: Rec): Rec => {
  const app = s.applications.find((a: Rec) => a.candidateId === c.id);
  const vac = s.vacancies.find((v: Rec) => v.id === (app?.vacancyId ?? c.vacancyId));
  return { ...c, stage: app?.stage ?? c.stage, status: app?.stage ?? c.status, applicationId: app?.id, appliedRole: vac?.title ?? c.appliedRole, vacancyTitle: vac?.title };
};

function dashboard(s: Rec, q: URLSearchParams) {
  const from = q.get("from"); const to = q.get("to"); const deptId = q.get("departmentId"); const vacId = q.get("vacancyId");
  let apps = s.applications as Rec[]; let cands = s.candidates as Rec[];
  if (from) { apps = apps.filter((a) => a.appliedAt >= from); cands = cands.filter((c) => c.createdAt >= from); }
  if (to) { const t = to + "T23:59:59"; apps = apps.filter((a) => a.appliedAt <= t); cands = cands.filter((c) => c.createdAt <= t); }
  if (deptId) { apps = apps.filter((a) => a.departmentId === deptId); cands = cands.filter((c) => c.departmentId === deptId); }
  if (vacId) apps = apps.filter((a) => a.vacancyId === vacId);
  const byStage = STAGES.map((stage) => ({ stage, label: stageLabel(stage), count: apps.filter((a) => a.stage === stage).length }));
  const last14 = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (13 - i));
    const key = d.toISOString().slice(0, 10);
    return { date: key, label: d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }), count: apps.filter((a) => String(a.appliedAt).slice(0, 10) === key).length };
  });
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(); d.setMonth(d.getMonth() - (5 - i));
    const key = d.toISOString().slice(0, 7);
    return { month: key, label: d.toLocaleDateString("en-IN", { month: "short" }), count: apps.filter((a) => String(a.appliedAt).startsWith(key)).length, joined: apps.filter((a) => a.stage === "joined" && String(a.appliedAt).startsWith(key)).length };
  });
  const deptWise = (s.departments as Rec[]).map((d) => ({
    departmentId: d.id, department: d.name, label: d.name,
    count: apps.filter((a) => a.departmentId === d.id).length,
    openings: (s.vacancies as Rec[]).filter((v) => v.departmentId === d.id && v.status === "published").reduce((n, v) => n + v.openings, 0),
  })).filter((d) => d.count || d.openings).sort((a, b) => b.count - a.count);
  const vacWise = (s.vacancies as Rec[]).map((v) => ({ vacancyId: v.id, vacancy: v.title, label: v.title, count: apps.filter((a) => a.vacancyId === v.id).length, openings: v.openings }))
    .sort((a, b) => b.count - a.count).slice(0, 8);
  const completed = apps.filter((a) => ["round1_completed", "round2_pending", "round2_completed", "hr_review", "selected", "offer_released", "offer_accepted", "joined"].includes(a.stage)).length;
  const r2done = apps.filter((a) => ["round2_completed", "hr_review", "selected", "offer_released", "offer_accepted", "joined"].includes(a.stage)).length;
  return {
    stats: {
      totalCandidates: cands.length, totalApplications: apps.length,
      openVacancies: (s.vacancies as Rec[]).filter((v) => v.status === "published").length,
      totalOpenings: (s.vacancies as Rec[]).filter((v) => v.status === "published").reduce((n, v) => n + v.openings, 0),
      departments: (s.departments as Rec[]).filter((d) => d.status === "active").length,
      interviewsScheduled: (s.interviews as Rec[]).filter((i) => i.status === "scheduled").length,
      interviewsCompleted: (s.interviews as Rec[]).filter((i) => i.status === "completed").length,
      selected: apps.filter((a) => ["selected", "offer_released", "offer_accepted", "joined"].includes(a.stage)).length,
      joined: apps.filter((a) => a.stage === "joined").length,
      rejected: apps.filter((a) => a.stage === "rejected").length,
      round1Completed: completed, round2Completed: r2done,
      avgScore: apps.length ? Math.round(apps.reduce((n, a) => n + (a.score || 0), 0) / apps.length) : 0,
      completionRate: apps.length ? Math.round((completed / apps.length) * 100) : 0,
      todayApplications: apps.filter((a) => String(a.appliedAt).slice(0, 10) === new Date().toISOString().slice(0, 10)).length,
    },
    charts: {
      applicationsOverTime: last14, departmentWise: deptWise, vacancyWise: vacWise,
      completionRate: [
        { label: "Round 1 completed", count: completed }, { label: "Round 2 completed", count: r2done },
        { label: "Selected", count: apps.filter((a) => ["selected", "offer_released", "offer_accepted", "joined"].includes(a.stage)).length },
        { label: "Joined", count: apps.filter((a) => a.stage === "joined").length },
      ],
      funnel: byStage.filter((x) => !["rejected", "on_hold"].includes(x.stage)),
      statusDistribution: byStage, monthlyTrend: months,
    },
  };
}

const ROUND1_QUESTIONS = [
  ["full_name", "What is your full name?", "உங்கள் முழுப் பெயர் என்ன?", "text"],
  ["age", "What is your age?", "உங்கள் வயது என்ன?", "number"],
  ["gender", "What is your gender?", "உங்கள் பாலினம் என்ன?", "text"],
  ["address", "Which town or village are you from? Please tell your address.", "நீங்கள் எந்த ஊரைச் சேர்ந்தவர்? உங்கள் முகவரியைச் சொல்லுங்கள்.", "text"],
  ["education", "What is your education qualification?", "உங்கள் கல்வித் தகுதி என்ன?", "text"],
  ["experience_years", "How many years of work experience do you have?", "உங்களுக்கு எத்தனை ஆண்டுகள் வேலை அனுபவம் உள்ளது?", "number"],
  ["previous_company", "Where did you work previously?", "முன்பு எங்கு வேலை செய்தீர்கள்?", "text"],
].map(([field_key, question_text, question_text_tamil, input_type], i) => ({
  id: `r1q-${i + 1}`, field_key, question_text, question_text_tamil, input_type, is_required: true, display_order: i + 1,
}));

/** Answer a contract request from the demo store. path includes query string. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function demoRequest(method: string, path: string, body: any, token: string | null): any {
  const s = demoStore();
  const [pathname, qs] = path.split("?");
  const q = new URLSearchParams(qs || "");
  const seg = pathname.split("/").filter(Boolean);
  const me = token?.startsWith("demo-token-") ? s.users.find((u: Rec) => u.id === token.slice(11)) : null;
  const b: Rec = body && typeof body === "object" ? body : {};

  /* ---- auth ---- */
  if (seg[0] === "auth") {
    if (seg[1] === "login" && method === "POST") {
      const u = s.users.find((x: Rec) => x.email.toLowerCase() === String(b.email || "").toLowerCase());
      if (!u || u.password !== b.password) throw new DemoError(401, "Invalid email or password. In demo mode use a demo account shown below.");
      u.lastLoginAt = new Date().toISOString(); save();
      return { token: `demo-token-${u.id}`, user: pubUser(u) };
    }
    if (seg[1] === "register" && method === "POST") {
      if (s.users.some((x: Rec) => x.email.toLowerCase() === String(b.email || "").toLowerCase()))
        throw new DemoError(409, "An account with this email already exists. Please sign in.");
      const u = { id: uid("user"), name: b.name || b.fullName || "Candidate", email: b.email, password: b.password, role: "candidate", status: "active", createdAt: new Date().toISOString() };
      s.users.push(u); save();
      return { token: `demo-token-${u.id}`, user: pubUser(u) };
    }
    if (seg[1] === "forgot-password") return { message: "Demo mode: no email is sent. Use a demo account password shown on the login page." };
    if (seg[1] === "reset-password") return { message: "Demo mode: password reset email is not sent without a backend." };
    if (seg[1] === "logout") return { message: "Signed out." };
    if (seg[1] === "me") { if (!me) throw new DemoError(401, "Not signed in."); return pubUser(me); }
  }
  if (seg[0] === "ai" && seg[1] === "status")
    return { status: "demo", configured: false, provider: "Demo mode — no backend connected", model: null, message: "AI evaluation runs as a local demo estimate only. Connect the backend for real AI scoring." };

  /* ---- departments / job roles ---- */
  if (seg[0] === "departments") {
    if (method === "GET" && !seg[1]) return s.departments;
    if (method === "POST") {
      const d: Rec = { id: uid("dept"), status: "active", isActive: true, headcountTarget: 0, createdAt: new Date().toISOString(), ...b };
      s.departments.push(d); audit("department.created", "Department", d.name); save(); return d;
    }
    const d = s.departments.find((x: Rec) => x.id === seg[1]);
    if (!d) throw new DemoError(404, "Department not found.");
    if (method === "GET") return d;
    Object.assign(d, b); if (b.status) d.isActive = b.status === "active";
    audit("department.updated", "Department", d.name); save(); return d;
  }
  if (seg[0] === "job-roles") {
    if (method === "GET" && !seg[1]) return s.jobRoles;
    if (method === "POST") {
      const dept = s.departments.find((x: Rec) => x.id === b.departmentId);
      const r = { id: uid("role"), status: "active", departmentName: dept?.name ?? "", createdAt: new Date().toISOString(), ...b, name: b.title || b.name };
      s.jobRoles.push(r); save(); return r;
    }
    const r = s.jobRoles.find((x: Rec) => x.id === seg[1]);
    if (!r) throw new DemoError(404, "Job role not found.");
    Object.assign(r, b); save(); return r;
  }

  /* ---- vacancies ---- */
  if (seg[0] === "vacancies") {
    if (seg[1] === "progress" && seg[2] === "departments") {
      return s.departments.map((d: Rec) => {
        const vacs = s.vacancies.filter((v: Rec) => v.departmentId === d.id);
        const apps = s.applications.filter((a: Rec) => a.departmentId === d.id);
        return {
          departmentId: d.id, department: d.name, departmentName: d.name,
          vacancies: vacs.length, openings: vacs.filter((v: Rec) => v.status === "published").reduce((n: number, v: Rec) => n + v.openings, 0),
          applications: apps.length,
          joined: apps.filter((a: Rec) => a.stage === "joined").length,
          selected: apps.filter((a: Rec) => ["selected", "offer_released", "offer_accepted", "joined"].includes(a.stage)).length,
        };
      });
    }
    if (method === "GET" && !seg[1]) {
      let list = s.vacancies.map((v: Rec) => vacOut(s, v));
      if (q.get("departmentId")) list = list.filter((v: Rec) => v.departmentId === q.get("departmentId"));
      if (q.get("status")) list = list.filter((v: Rec) => v.status === q.get("status"));
      if (q.get("search")) list = list.filter((v: Rec) => v.title.toLowerCase().includes(q.get("search")!.toLowerCase()));
      return list;
    }
    if (method === "POST" && !seg[1]) {
      const dept = s.departments.find((x: Rec) => x.id === b.departmentId);
      const v: Rec = { id: uid("vac"), status: "draft", openings: 1, filled: 0, skills: [], location: "Textile cluster, Tamil Nadu", employmentType: "Full-time", shift: "Rotational shift", departmentName: dept?.name ?? "", createdAt: new Date().toISOString(), ...b };
      s.vacancies.unshift(v); audit("vacancy.created", "Vacancy", v.title); save(); return vacOut(s, v);
    }
    const v = s.vacancies.find((x: Rec) => x.id === seg[1]);
    if (!v) throw new DemoError(404, "Vacancy not found.");
    if (seg[2] === "applications")
      return s.applications.filter((a: Rec) => a.vacancyId === v.id).map((a: Rec) => ({ ...a, candidate: candOut(s, s.candidates.find((c: Rec) => c.id === a.candidateId) || {}) }));
    if (seg[2] === "status" && method === "PATCH") { v.status = b.status; audit("vacancy.status", "Vacancy", `${v.title} → ${b.status}`); save(); return vacOut(s, v); }
    if (method === "GET") return vacOut(s, v);
    const dept = s.departments.find((x: Rec) => x.id === (b.departmentId ?? v.departmentId));
    Object.assign(v, b, { departmentName: dept?.name ?? v.departmentName });
    audit("vacancy.updated", "Vacancy", v.title); save(); return vacOut(s, v);
  }

  /* ---- candidates ---- */
  if (seg[0] === "candidates") {
    if (seg[1] === "export") return (s.candidates as Rec[]).map((c) => exportCandidate(candOut(s, c)));
    if (seg[1] === "import" && seg[2] === "preview") {
      const rows: Rec[] = b.rows || [];
      return { rows: rows.map((r, i) => previewRow(s, r, i)), total: rows.length };
    }
    if (seg[1] === "import" && method === "POST") {
      const rows: Rec[] = b.rows || []; let created = 0; let skipped = 0;
      for (const r of rows) {
        const p = previewRow(s, r, 0);
        if (!p.valid || p.duplicate) { skipped++; continue; }
        createCandidateWithApplication(s, p.data, null); created++;
      }
      audit("candidate.imported", "Candidate", `${created} created, ${skipped} skipped`);
      notify("Candidate import finished", `${created} candidates imported, ${skipped} skipped (demo).`, "import");
      save(); return { created, skipped, total: rows.length };
    }
    if (method === "GET" && !seg[1]) {
      let list = (s.candidates as Rec[]).map((c) => candOut(s, c));
      const search = (q.get("search") || "").toLowerCase();
      if (search) list = list.filter((c) => [c.fullName, c.phone, c.email, c.candidateCode, c.appliedRole].join(" ").toLowerCase().includes(search));
      if (q.get("departmentId")) list = list.filter((c) => c.departmentId === q.get("departmentId"));
      if (q.get("status")) list = list.filter((c) => c.status === q.get("status"));
      if (q.get("stage")) list = list.filter((c) => c.stage === q.get("stage"));
      if (q.get("source")) list = list.filter((c) => c.source === q.get("source"));
      const sort = q.get("sort") || "newest";
      list.sort((a, c) => sort === "score" ? (c.score || 0) - (a.score || 0) : sort === "name" ? a.fullName.localeCompare(c.fullName) : sort === "oldest" ? String(a.createdAt).localeCompare(String(c.createdAt)) : String(c.createdAt).localeCompare(String(a.createdAt)));
      const page = Math.max(1, Number(q.get("page") || 1)); const pageSize = Math.max(1, Number(q.get("pageSize") || 20));
      return { data: list.slice((page - 1) * pageSize, page * pageSize), total: list.length, page, pageSize };
    }
    if (method === "POST" && !seg[1]) {
      const phone = String(b.phone || "").replace(/\D/g, "").slice(-10);
      const email = String(b.email || "").toLowerCase();
      const dup = s.candidates.find((c: Rec) => (phone && c.phone === phone) || (email && c.email?.toLowerCase() === email));
      if (dup && !b.allowDuplicate) throw new DemoError(409, `A candidate with this ${phone && dup.phone === phone ? "mobile number" : "email"} already exists (${dup.candidateCode}).`, { existingId: dup.id, id: dup.id });
      const cand = createCandidateWithApplication(s, b, b.vacancyId || null);
      audit("candidate.created", "Candidate", cand.fullName);
      notify("New candidate", `${cand.fullName} applied for ${cand.appliedRole || "a role"} (demo).`, "application");
      save(); return candOut(s, cand);
    }
    const c = s.candidates.find((x: Rec) => x.id === seg[1]);
    if (!c) throw new DemoError(404, "Candidate not found.");
    if (seg[2] === "timeline") {
      const app = s.applications.find((a: Rec) => a.candidateId === c.id);
      const ints = s.interviews.filter((i: Rec) => i.candidateId === c.id);
      return [
        { id: "t0", type: "application", title: "Application received", description: `${c.source} · ${c.appliedRole || ""}`, at: c.createdAt },
        ...((app?.history || []) as Rec[]).map((h, i) => ({ id: `th${i}`, type: "stage", title: stageLabel(h.stage), description: h.note || "", at: h.at })),
        ...ints.map((i: Rec) => ({ id: i.id, type: "interview", title: `Interview — ${i.status}`, description: `${i.mode} · ${i.interviewerName}`, at: i.scheduledAt })),
      ].sort((a, x) => String(x.at).localeCompare(String(a.at)));
    }
    if (seg[2] === "documents") {
      if (seg[3] && seg[4] === "download") {
        const doc = (c.documents || []).find((d: Rec) => d.id === seg[3]);
        if (!doc) throw new DemoError(404, "Document not found.");
        return { name: doc.name, content: doc.content || `Demo document placeholder for ${doc.name}. No real file is stored in demo mode.`, mime: doc.mime || "text/plain" };
      }
      if (method === "POST") {
        const doc = { id: uid("doc"), name: b.name || "document", type: b.type || "Document", size: b.size || 0, mime: b.mime, content: b.content, uploadedAt: new Date().toISOString() };
        c.documents = [...(c.documents || []), doc]; save(); return doc;
      }
      return c.documents || [];
    }
    if (seg[2] === "photo" && method === "POST") {
      c.photoUrl = b.dataUrl || null; save();
      return { ...candOut(s, c), photo_url: c.photoUrl, candidate_photo_url: c.photoUrl };
    }
    if (method === "GET") return candOut(s, c);
    // PUT/PATCH update — accept camelCase (new UI) and the preserved Round 1 payload
    const map: Rec = { fullName: "fullName", age: "age", gender: "gender", bloodGroup: "bloodGroup", phone: "phone", email: "email", address: "address", education: "education", experienceYears: "experienceYears", previousCompany: "previousCompany", candidateLevel: "candidateLevel" };
    for (const [k, v] of Object.entries(b)) if (v !== undefined) c[map[k] || k] = v;
    if (b.fullName) c.name = b.fullName;
    c.updatedAt = new Date().toISOString(); save(); return candOut(s, c);
  }

  /* ---- applications ---- */
  if (seg[0] === "applications") {
    if (seg[1] === "pipeline" && seg[2] === "summary")
      return STAGES.map((stage) => ({ stage, label: stageLabel(stage), count: s.applications.filter((a: Rec) => a.stage === stage).length }));
    if (method === "GET" && !seg[1]) {
      let list = s.applications.map((a: Rec) => ({ ...a, candidate: candOut(s, s.candidates.find((c: Rec) => c.id === a.candidateId) || {}) }));
      if (q.get("stage")) list = list.filter((a: Rec) => a.stage === q.get("stage"));
      if (q.get("departmentId")) list = list.filter((a: Rec) => a.departmentId === q.get("departmentId"));
      if (q.get("vacancyId")) list = list.filter((a: Rec) => a.vacancyId === q.get("vacancyId"));
      if (q.get("candidateId")) list = list.filter((a: Rec) => a.candidateId === q.get("candidateId"));
      return list;
    }
    if (method === "POST" && !seg[1]) {
      const cand = s.candidates.find((c: Rec) => c.id === b.candidateId);
      const vac = s.vacancies.find((v: Rec) => v.id === b.vacancyId);
      if (!cand || !vac) throw new DemoError(400, "Candidate and vacancy are required.");
      const app = { id: uid("app"), candidateId: cand.id, candidateName: cand.fullName, vacancyId: vac.id, vacancyTitle: vac.title, departmentId: vac.departmentId, departmentName: vac.departmentName, stage: "applied", status: "applied", score: cand.score || 0, source: b.source || cand.source, appliedAt: new Date().toISOString(), createdAt: new Date().toISOString(), history: [{ stage: "applied", at: new Date().toISOString(), by: "Candidate", note: "Application received" }] };
      s.applications.unshift(app); save(); return app;
    }
    const a = s.applications.find((x: Rec) => x.id === seg[1]);
    if (!a) throw new DemoError(404, "Application not found.");
    if (seg[2] === "stage" && method === "PATCH") {
      a.stage = b.stage; a.status = b.stage; a.updatedAt = new Date().toISOString();
      a.history = [...(a.history || []), { stage: b.stage, at: a.updatedAt, by: me?.name || "HR Team", note: b.note || `Moved to ${stageLabel(b.stage)}` }];
      const cand = s.candidates.find((c: Rec) => c.id === a.candidateId);
      if (cand) { cand.stage = b.stage; cand.status = b.stage; }
      if (["selected", "offer_released"].includes(b.stage) && !s.onboarding.some((o: Rec) => o.applicationId === a.id)) {
        s.onboarding.unshift({ id: uid("onb"), candidateId: a.candidateId, candidateName: a.candidateName, applicationId: a.id, vacancyTitle: a.vacancyTitle, departmentName: a.departmentName, offerStatus: b.stage === "offer_released" ? "released" : "pending", offerDate: b.stage === "offer_released" ? new Date().toISOString() : null, joiningDate: null, status: "offer_stage", buddy: "", inductionAt: null, checklist: ["Aadhaar & PAN copy", "Bank account details", "Medical fitness", "PF / ESI form", "Uniform & ID card", "Safety induction"].map((label) => ({ label, done: false })), createdAt: new Date().toISOString() });
      }
      audit("application.stage_changed", "Application", `${a.candidateName} → ${stageLabel(b.stage)}`);
      save(); return a;
    }
    if (method === "GET") return { ...a, candidate: candOut(s, s.candidates.find((c: Rec) => c.id === a.candidateId) || {}) };
    Object.assign(a, b); save(); return a;
  }

  /* ---- interviews ---- */
  if (seg[0] === "interviews") {
    if (method === "GET" && !seg[1]) {
      let list = [...s.interviews].sort((a: Rec, c: Rec) => String(a.scheduledAt).localeCompare(String(c.scheduledAt)));
      if (q.get("status")) list = list.filter((i: Rec) => i.status === q.get("status"));
      if (q.get("candidateId")) list = list.filter((i: Rec) => i.candidateId === q.get("candidateId"));
      return list;
    }
    if (method === "POST" && !seg[1]) {
      // Preserved Round 1 creates an interview with candidate_id only.
      const candId = b.candidate_id || b.candidateId;
      const cand = s.candidates.find((c: Rec) => c.id === candId);
      const app = s.applications.find((a: Rec) => a.candidateId === candId);
      const itv = {
        id: uid("int"), candidateId: candId, candidateName: cand?.fullName || b.candidateName || "",
        applicationId: b.applicationId || app?.id || null, vacancyId: b.vacancyId || app?.vacancyId || null,
        vacancyTitle: b.vacancyTitle || app?.vacancyTitle || cand?.appliedRole || "",
        departmentId: b.departmentId || app?.departmentId || cand?.departmentId || null,
        departmentName: b.departmentName || app?.departmentName || cand?.departmentName || "",
        interviewerName: b.interviewerName || b.interviewer || "HR Team", interviewerId: b.interviewerId || null,
        scheduledAt: b.scheduledAt || b.scheduled_at || new Date().toISOString(),
        mode: b.mode || "In person", location: b.location || "HR office, Main gate",
        status: b.status || "scheduled", round: b.round || 1, score: null, recommendation: "", notes: b.notes || "",
        createdAt: new Date().toISOString(),
      };
      s.interviews.unshift(itv);
      if (app && app.stage === "applied") { app.stage = "round1_pending"; app.status = "round1_pending"; }
      audit("interview.scheduled", "Interview", itv.candidateName); save(); return itv;
    }
    const itv = s.interviews.find((x: Rec) => x.id === seg[1]);
    if (!itv) throw new DemoError(404, "Interview not found.");
    if (seg[2] === "rounds") return [
      { id: `${itv.id}-r1`, interviewId: itv.id, round_number: 1, roundNumber: 1, name: "Round 1 — Basic information", status: itv.round >= 1 ? itv.status : "pending" },
      { id: `${itv.id}-r2`, interviewId: itv.id, round_number: 2, roundNumber: 2, name: "Round 2 — Technical", status: itv.round >= 2 ? itv.status : "pending" },
    ];
    if (seg[2] === "answers") return s.roundAnswers.filter((a: Rec) => a.interviewId === itv.id);
    if (seg[2] === "summary" || seg[2] === "evaluation") {
      const r2 = Object.values(s.round2 as Rec).find((r: Rec) => r.interviewId === itv.id) as Rec | undefined;
      return r2?.evaluation || {
        score: itv.score, recommendation: itv.recommendation || "Pending HR review",
        summary: itv.notes || "Evaluation will appear after the interview rounds are completed.",
        strengths: itv.score ? ["Communication in Tamil", "Shift readiness"] : [], concerns: [],
        note: "AI output is a recommendation only. HR makes the final decision.",
      };
    }
    if (seg[2] === "status" && method === "PATCH") { itv.status = b.status; save(); return itv; }
    if (method === "GET") return itv;
    Object.assign(itv, b); audit("interview.updated", "Interview", itv.candidateName); save(); return itv;
  }

  /* ---- round one (preserved flow) ---- */
  if (seg[0] === "round-one") {
    if (seg[1] === "session" && method === "POST") {
      const cand: Rec = { id: uid("cand"), fullName: b.fullName, name: b.fullName, stage: "round1_pending", status: "round1_pending", source: "round_one", createdAt: new Date().toISOString() };
      s.candidates.unshift(cand);
      const itv: Rec = { id: uid("int"), candidateId: cand.id, candidateName: b.fullName, status: "in_progress", round: 1, createdAt: new Date().toISOString() };
      s.interviews.unshift(itv); save();
      return { candidateId: cand.id, fullName: b.fullName, interviewId: itv.id, roundId: `${itv.id}-r1`, roundTwoId: `${itv.id}-r2`, token: null, guest: true };
    }
    if (seg[1] === "questions") return ROUND1_QUESTIONS;
    if (seg[1] === "answers" && method === "POST") {
      const existing = s.roundAnswers.find((a: Rec) => a.roundId === b.roundId && a.questionId === b.questionId);
      if (existing) Object.assign(existing, b, { updatedAt: new Date().toISOString() });
      else s.roundAnswers.push({ id: uid("ans"), ...b, createdAt: new Date().toISOString() });
      save(); return { saved: true };
    }
    if (seg[1] === "answers" && method === "GET") return s.roundAnswers.filter((a: Rec) => a.roundId === seg[2]);
    if (seg[1] === "confirm" && method === "POST") {
      const app = s.applications.find((a: Rec) => a.candidateId === b.candidateId);
      if (app) { app.stage = "round1_completed"; app.status = "round1_completed"; app.history = [...(app.history || []), { stage: "round1_completed", at: new Date().toISOString(), by: "Candidate", note: "Round 1 confirmed" }]; }
      const cand = s.candidates.find((c: Rec) => c.id === b.candidateId);
      if (cand) { cand.stage = "round1_completed"; cand.status = "round1_completed"; }
      notify("Round 1 completed", `${cand?.fullName || "A candidate"} completed Round 1 (demo).`, "interview");
      save(); return { confirmed: true, nextRound: 2, applicationId: app?.id, interviewId: b.interviewId, candidateId: b.candidateId };
    }
  }

  /* ---- round two ---- */
  if (seg[0] === "round-two") {
    if (seg[1] === "start" && method === "POST") {
      const app = s.applications.find((a: Rec) => a.id === b.applicationId) || s.applications.find((a: Rec) => a.candidateId === b.candidateId);
      const itv = s.interviews.find((i: Rec) => i.id === b.interviewId) || s.interviews.find((i: Rec) => i.applicationId === app?.id);
      const deptId = app?.departmentId || b.departmentId;
      let qs = (s.questions as Rec[]).filter((x) => x.round === 2 && x.status === "active" && (x.departmentId === deptId || !x.departmentId));
      if (qs.length < 5) qs = [...qs, ...(s.questions as Rec[]).filter((x) => x.round === 2 && x.status === "active" && !qs.includes(x))];
      const chosen = qs.slice(0, 6);
      const roundId = uid("r2");
      s.round2[roundId] = { roundId, applicationId: app?.id || b.applicationId || null, interviewId: itv?.id || b.interviewId || null, candidateId: app?.candidateId || b.candidateId || null, questionIds: chosen.map((x) => x.id), answers: [], status: "in_progress", startedAt: new Date().toISOString() };
      if (app && ["round1_completed", "shortlisted"].includes(app.stage)) { app.stage = "round2_pending"; app.status = "round2_pending"; }
      save();
      return { roundId, questions: chosen, applicationId: app?.id, interviewId: itv?.id };
    }
    if (seg[1] === "answers" && method === "POST") {
      const r = s.round2[b.roundId]; if (!r) throw new DemoError(404, "Round 2 session not found. Please start again.");
      const ex = r.answers.find((a: Rec) => a.questionId === b.questionId);
      if (ex) Object.assign(ex, b); else r.answers.push({ id: uid("r2a"), ...b });
      save(); return { saved: true };
    }
    if (seg[1] === "submit" && method === "POST") {
      const r = s.round2[b.roundId]; if (!r) throw new DemoError(404, "Round 2 session not found. Please start again.");
      if (Array.isArray(b.answers)) r.answers = b.answers;
      const evaluation = evaluateRound2(s, r);
      r.evaluation = evaluation; r.status = "completed"; r.submittedAt = new Date().toISOString();
      const app = s.applications.find((a: Rec) => a.id === r.applicationId);
      if (app) { app.stage = "round2_completed"; app.status = "round2_completed"; app.score = evaluation.score; app.history = [...(app.history || []), { stage: "round2_completed", at: r.submittedAt, by: "Candidate", note: `Round 2 submitted — demo score ${evaluation.score}` }]; }
      const cand = s.candidates.find((c: Rec) => c.id === r.candidateId);
      if (cand) { cand.stage = "round2_completed"; cand.status = "round2_completed"; cand.score = evaluation.score; cand.matchScore = evaluation.score; }
      notify("Round 2 completed", `${cand?.fullName || "A candidate"} completed Round 2 (demo score ${evaluation.score}).`, "interview");
      save(); return { roundId: r.roundId, evaluation, ...evaluation };
    }
    if (seg[1] === "result") {
      const r = s.round2[seg[2]]; if (!r) throw new DemoError(404, "Round 2 result not found.");
      return { roundId: r.roundId, status: r.status, answers: r.answers, evaluation: r.evaluation || null };
    }
  }

  /* ---- questions ---- */
  if (seg[0] === "questions") {
    if (seg[1] === "export") return (s.questions as Rec[]).map((x) => ({ Question: x.text, Tamil: x.textTamil, Department: x.departmentName, Category: x.category, Difficulty: x.difficulty, Type: x.type, Round: x.round, Status: x.status }));
    if (seg[1] === "import" && method === "POST") {
      const rows: Rec[] = b.rows || []; let created = 0;
      for (const r of rows) {
        const text = r.Question || r.question || r.text; if (!text) continue;
        const dept = s.departments.find((d: Rec) => d.name.toLowerCase() === String(r.Department || r.department || "").toLowerCase());
        s.questions.unshift({ id: uid("q"), text, questionText: text, textTamil: r.Tamil || r.tamil || "", question_text_tamil: r.Tamil || "", category: (r.Category || r.category || "technical").toLowerCase(), departmentId: dept?.id ?? null, departmentName: dept?.name || r.Department || "General", difficulty: (r.Difficulty || "medium").toLowerCase(), type: (r.Type || "voice").toLowerCase(), round: Number(r.Round || 2), options: [], correctOption: null, status: "active", isActive: true, createdAt: new Date().toISOString() });
        created++;
      }
      save(); return { created, total: rows.length };
    }
    if (method === "GET" && !seg[1]) {
      let list = [...s.questions];
      if (q.get("departmentId")) list = list.filter((x: Rec) => x.departmentId === q.get("departmentId"));
      if (q.get("category")) list = list.filter((x: Rec) => x.category === q.get("category"));
      if (q.get("difficulty")) list = list.filter((x: Rec) => x.difficulty === q.get("difficulty"));
      if (q.get("type")) list = list.filter((x: Rec) => x.type === q.get("type"));
      if (q.get("search")) list = list.filter((x: Rec) => x.text.toLowerCase().includes(q.get("search")!.toLowerCase()));
      return list;
    }
    if (method === "POST" && !seg[1]) {
      const dept = s.departments.find((d: Rec) => d.id === b.departmentId);
      const item: Rec = { id: uid("q"), status: "active", isActive: true, options: [], round: 2, departmentName: dept?.name || "General", createdAt: new Date().toISOString(), ...b, questionText: b.text, question_text_tamil: b.textTamil };
      s.questions.unshift(item); audit("question.created", "Question", item.text?.slice(0, 60)); save(); return item;
    }
    const item = s.questions.find((x: Rec) => x.id === seg[1]);
    if (!item) throw new DemoError(404, "Question not found.");
    if (seg[2] === "status" && method === "PATCH") { item.status = b.status; item.isActive = b.status === "active"; save(); return item; }
    if (method === "GET") return item;
    Object.assign(item, b, { questionText: b.text ?? item.text, question_text_tamil: b.textTamil ?? item.textTamil });
    save(); return item;
  }

  if (seg[0] === "dashboard" && seg[1] === "overview") return dashboard(s, q);

  if (seg[0] === "reports") {
    const type = seg[1] || "candidates";
    const from = q.get("from"); const to = q.get("to"); const deptId = q.get("departmentId");
    const inRange = (d: string) => (!from || d >= from) && (!to || d <= to + "T23:59:59");
    if (type === "candidates") return (s.candidates as Rec[]).filter((c) => inRange(c.createdAt) && (!deptId || c.departmentId === deptId)).map((c) => exportCandidate(candOut(s, c)));
    if (type === "applications" || type === "pipeline") return (s.applications as Rec[]).filter((a) => inRange(a.appliedAt) && (!deptId || a.departmentId === deptId)).map((a) => ({ Candidate: a.candidateName, Role: a.vacancyTitle, Department: a.departmentName, Stage: stageLabel(a.stage), Score: a.score, Source: a.source, AppliedOn: String(a.appliedAt).slice(0, 10) }));
    if (type === "vacancies") return (s.vacancies as Rec[]).filter((v) => !deptId || v.departmentId === deptId).map((v) => { const o = vacOut(s, v); return { Role: v.title, Department: v.departmentName, Status: v.status, Openings: v.openings, Applications: o.applicationsCount, Filled: o.filled, ClosingDate: String(v.closingDate || "").slice(0, 10) }; });
    if (type === "departments") return (demoRequest("GET", "/vacancies/progress/departments", null, token) as Rec[]).map((d) => ({ Department: d.department, Vacancies: d.vacancies, Openings: d.openings, Applications: d.applications, Selected: d.selected, Joined: d.joined }));
    if (type === "interviews") return (s.interviews as Rec[]).filter((i) => inRange(i.scheduledAt) && (!deptId || i.departmentId === deptId)).map((i) => ({ Candidate: i.candidateName, Role: i.vacancyTitle, Department: i.departmentName, Interviewer: i.interviewerName, ScheduledAt: String(i.scheduledAt).slice(0, 16).replace("T", " "), Mode: i.mode, Status: i.status, Score: i.score ?? "" }));
    if (type === "onboarding" || type === "joining") return (s.onboarding as Rec[]).map((o) => ({ Candidate: o.candidateName, Role: o.vacancyTitle, Department: o.departmentName, OfferStatus: o.offerStatus, OfferDate: String(o.offerDate || "").slice(0, 10), JoiningDate: String(o.joiningDate || "").slice(0, 10), Status: o.status }));
    if (type === "sources") {
      const map = new Map<string, number>();
      (s.candidates as Rec[]).forEach((c) => map.set(c.source, (map.get(c.source) || 0) + 1));
      return [...map.entries()].map(([Source, Candidates]) => ({ Source, Candidates })).sort((a, c) => c.Candidates - a.Candidates);
    }
    throw new DemoError(404, `Unknown report type: ${type}`);
  }

  if (seg[0] === "notifications") {
    if (seg[1] === "read-all") { s.notifications.forEach((n: Rec) => { n.read = true; n.isRead = true; }); save(); return { updated: true }; }
    if (seg[1] && seg[2] === "read") { const n = s.notifications.find((x: Rec) => x.id === seg[1]); if (n) { n.read = true; n.isRead = true; } save(); return n || { updated: true }; }
    return s.notifications;
  }
  if (seg[0] === "onboarding") {
    if (method === "GET" && !seg[1]) return s.onboarding;
    if (method === "POST" && !seg[1]) { const o = { id: uid("onb"), checklist: [], status: "offer_stage", createdAt: new Date().toISOString(), ...b }; s.onboarding.unshift(o); save(); return o; }
    const o = s.onboarding.find((x: Rec) => x.id === seg[1]);
    if (!o) throw new DemoError(404, "Onboarding record not found.");
    if (method === "GET") return o;
    Object.assign(o, b); audit("onboarding.updated", "Onboarding", o.candidateName); save(); return o;
  }
  if (seg[0] === "users") {
    if (method === "GET" && !seg[1]) return s.users.map(pubUser);
    if (method === "POST" && !seg[1]) {
      if (s.users.some((x: Rec) => x.email.toLowerCase() === String(b.email || "").toLowerCase())) throw new DemoError(409, "A user with this email already exists.");
      const u: Rec = { id: uid("user"), status: "active", password: b.password || "demo123", createdAt: new Date().toISOString(), ...b };
      s.users.push(u); audit("user.created", "User", u.email); save(); return pubUser(u);
    }
    const u = s.users.find((x: Rec) => x.id === seg[1]);
    if (!u) throw new DemoError(404, "User not found.");
    if (method === "GET") return pubUser(u);
    Object.assign(u, b); save(); return pubUser(u);
  }
  if (seg[0] === "audit-logs") return s.auditLogs;

  throw new DemoError(404, `Demo mode does not implement ${method} ${pathname}.`);
}

function exportCandidate(c: Rec): Rec {
  return {
    Code: c.candidateCode, Name: c.fullName, Phone: c.phone, Email: c.email, Department: c.departmentName,
    Role: c.appliedRole || "", Stage: stageLabel(c.stage || ""), Score: c.score ?? "", ExperienceYears: c.experienceYears,
    Education: c.education, Source: c.source, City: c.city || "", AppliedOn: String(c.createdAt || "").slice(0, 10),
  };
}
function previewRow(s: Rec, r: Rec, i: number) {
  const get = (...ks: string[]) => { for (const k of ks) if (r[k]) return String(r[k]).trim(); return ""; };
  const name = get("Name", "name", "fullName", "FullName");
  const phone = get("Phone", "phone", "Mobile", "mobile").replace(/\D/g, "").slice(-10);
  const email = get("Email", "email");
  const deptName = get("Department", "department");
  const dept = s.departments.find((d: Rec) => d.name.toLowerCase() === deptName.toLowerCase());
  const errors: string[] = [];
  if (name.length < 3) errors.push("Name is missing or too short");
  if (!/^[6-9]\d{9}$/.test(phone)) errors.push("Invalid 10-digit mobile");
  if (email && !/^\S+@\S+\.\S+$/.test(email)) errors.push("Invalid email");
  const duplicate = s.candidates.some((c: Rec) => c.phone === phone || (email && c.email?.toLowerCase() === email.toLowerCase()));
  return {
    row: i + 1, name, phone, email, department: dept?.name || deptName || "—",
    valid: errors.length === 0, duplicate, errors,
    data: { fullName: name, phone, email, departmentId: dept?.id, education: get("Education", "education"), experienceYears: Number(get("ExperienceYears", "experience", "Experience")) || 0, source: get("Source", "source") || "Import", city: get("City", "city") },
  };
}
function createCandidateWithApplication(s: Rec, b: Rec, vacancyId: string | null): Rec {
  const vac = vacancyId ? s.vacancies.find((v: Rec) => v.id === vacancyId)
    : b.departmentId ? s.vacancies.find((v: Rec) => v.departmentId === b.departmentId && v.status === "published") : null;
  const dept = s.departments.find((d: Rec) => d.id === (b.departmentId || vac?.departmentId));
  const n = 1001 + s.candidates.length + Math.floor(Math.random() * 50);
  const cand: Rec = {
    id: uid("cand"), candidateCode: b.candidateCode || `CAN-${n}`,
    fullName: b.fullName || b.name || "", name: b.fullName || b.name || "",
    phone: String(b.phone || "").replace(/\D/g, "").slice(-10), email: b.email || "",
    age: b.age ?? null, gender: b.gender ?? null, bloodGroup: b.bloodGroup ?? null,
    address: b.address || "", city: b.city || "", education: b.education || "",
    experienceYears: Number(b.experienceYears ?? b.experience ?? 0) || 0,
    previousCompany: b.previousCompany || "", currentCompany: b.currentCompany || "",
    skills: Array.isArray(b.skills) ? b.skills : String(b.skills || "").split(",").map((x: string) => x.trim()).filter(Boolean),
    departmentId: dept?.id ?? null, departmentName: dept?.name || b.departmentName || "",
    vacancyId: vac?.id ?? null, appliedRole: vac?.title || b.appliedRole || "",
    source: b.source || "Job page", status: "applied", stage: "applied",
    score: b.score ?? null, matchScore: b.score ?? null,
    expectedSalary: b.expectedSalary ?? null, noticePeriod: b.noticePeriod || "",
    shiftPreference: b.shiftPreference || "", languages: b.languages || "Tamil",
    candidateLevel: b.candidateLevel || "workmen", photoUrl: null, documents: [],
    consent: Boolean(b.consent), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
  s.candidates.unshift(cand);
  if (vac) {
    s.applications.unshift({
      id: uid("app"), candidateId: cand.id, candidateName: cand.fullName, vacancyId: vac.id, vacancyTitle: vac.title,
      departmentId: vac.departmentId, departmentName: vac.departmentName, stage: "applied", status: "applied",
      score: cand.score, source: cand.source, appliedAt: cand.createdAt, createdAt: cand.createdAt,
      history: [{ stage: "applied", at: cand.createdAt, by: "Candidate", note: "Application received" }],
    });
  }
  return cand;
}
function evaluateRound2(s: Rec, r: Rec) {
  const per = (r.answers as Rec[]).map((a) => {
    const question = s.questions.find((x: Rec) => x.id === a.questionId);
    let pts: number; let note: string;
    if (question?.type === "mcq") {
      const correct = Number(a.selectedOption ?? a.optionIndex) === question.correctOption;
      pts = correct ? 100 : 25; note = correct ? "Correct option" : "Incorrect option";
    } else {
      const text = String(a.answerText || a.answer || "").trim();
      const words = text.split(/\s+/).filter(Boolean).length;
      pts = words === 0 ? 0 : Math.min(95, 35 + words * 4 + (/safety|பாதுகாப்பு|quality|தரம்|check|சோதி/i.test(text) ? 15 : 0));
      note = words === 0 ? "No answer given" : words < 8 ? "Very short answer" : "Detailed practical answer";
    }
    return { questionId: a.questionId, question: question?.text || "", answer: a.answerText || a.answer || (question?.options?.[Number(a.selectedOption)] ?? ""), score: pts, note };
  });
  const score = per.length ? Math.round(per.reduce((n, x) => n + x.score, 0) / per.length) : 0;
  return {
    score, maxScore: 100,
    recommendation: score >= 75 ? "Recommended for HR review" : score >= 55 ? "Consider — HR to review answers" : "Not recommended on this round",
    summary: `Demo estimate from answer completeness and MCQ correctness (score ${score}/100). This is not a real AI evaluation.`,
    strengths: per.filter((x) => x.score >= 75).map((x) => x.note).slice(0, 3),
    concerns: per.filter((x) => x.score < 50).map((x) => `${x.note}: ${x.question}`).slice(0, 3),
    answers: per,
    note: "AI output is a recommendation only. HR makes the final decision.",
    isDemoEstimate: true,
  };
}
