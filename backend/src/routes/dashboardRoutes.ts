import { Router } from "express";
import { query } from "../config/database.js";
import { requireAuth, requireRole } from "../lib/auth.js";
import { STAGES, asyncHandler, optStr } from "../lib/utils.js";

const router = Router();
router.use(requireAuth);
router.use(requireRole("super_admin", "hr_admin", "hr_executive", "department_manager"));

interface Filters { from: string | null; to: string | null; departmentId: string | null; vacancyId: string | null }

function filters(req: any): Filters {
  return {
    from: optStr(req.query, "from"),
    to: optStr(req.query, "to"),
    departmentId: req.user.role === "department_manager"
      ? req.user.departmentId
      : optStr(req.query, "departmentId"),
    vacancyId: optStr(req.query, "vacancyId"),
  };
}

/** Build `alias.created_at >= $n` style conditions for a table alias. */
function rangeConds(alias: string, f: Filters, values: unknown[], dateCol = "created_at"): string[] {
  const conds: string[] = [];
  if (f.from) { values.push(f.from); conds.push(`${alias}.${dateCol} >= $${values.length}`); }
  if (f.to) { values.push(f.to); conds.push(`${alias}.${dateCol} <= $${values.length}`); }
  return conds;
}
const whereOf = (conds: string[]) => (conds.length ? `WHERE ${conds.join(" AND ")}` : "");

function bucketByDay(rows: { created_at: string }[]): { date: string; count: number }[] {
  const map = new Map<string, number>();
  for (const r of rows) {
    const day = new Date(r.created_at).toISOString().slice(0, 10);
    map.set(day, (map.get(day) || 0) + 1);
  }
  return [...map.entries()].sort().map(([date, count]) => ({ date, count }));
}
function bucketByMonth(rows: { created_at: string }[]): { month: string; count: number }[] {
  const map = new Map<string, number>();
  for (const r of rows) {
    const month = new Date(r.created_at).toISOString().slice(0, 7);
    map.set(month, (map.get(month) || 0) + 1);
  }
  return [...map.entries()].sort().map(([month, count]) => ({ month, count }));
}

async function overview(f: Filters) {
  // Applications scope (department/vacancy/range) reused across aggregates.
  const appValues: unknown[] = [];
  const appConds = rangeConds("a", f, appValues);
  if (f.departmentId) { appValues.push(f.departmentId); appConds.push(`a.department_id=$${appValues.length}`); }
  if (f.vacancyId) { appValues.push(f.vacancyId); appConds.push(`a.vacancy_id=$${appValues.length}`); }
  const appWhere = whereOf(appConds);

  const intValues: unknown[] = [];
  const intConds = rangeConds("i", f, intValues);
  if (f.departmentId) { intValues.push(f.departmentId); intConds.push(`i.department_id=$${intValues.length}`); }
  if (f.vacancyId) {
    intValues.push(f.vacancyId);
    intConds.push(`i.application_id IN (SELECT id FROM applications WHERE vacancy_id=$${intValues.length})`);
  }
  const intWhere = whereOf(intConds);

  const candValues: unknown[] = [];
  const candConds = rangeConds("c", f, candValues);
  if (f.departmentId) { candValues.push(f.departmentId); candConds.push(`c.preferred_department_id=$${candValues.length}`); }
  const candWhere = whereOf(candConds);

  const [
    totalCandidates, newCandidates, totalApplications, stageRows,
    interviewRows, openVacancies, activeDepartments, appDates, deptRows, vacancyRows, statusRows,
  ] = await Promise.all([
    query(`SELECT COUNT(*)::int AS c FROM candidates c ${f.departmentId ? "WHERE c.preferred_department_id=$1" : ""}`,
      f.departmentId ? [f.departmentId] : []),
    query(`SELECT COUNT(*)::int AS c FROM candidates c ${candWhere}`, candValues),
    query(`SELECT COUNT(*)::int AS c FROM applications a ${appWhere}`, appValues),
    query(`SELECT a.stage, COUNT(*)::int AS c FROM applications a ${appWhere} GROUP BY a.stage`, appValues),
    query(`SELECT i.status, COUNT(*)::int AS c FROM interviews i ${intWhere} GROUP BY i.status`, intValues),
    query(`SELECT COUNT(*)::int AS c, COALESCE(SUM(openings),0)::int AS openings FROM vacancies
           WHERE status='published' ${f.departmentId ? "AND department_id=$1" : ""}`,
      f.departmentId ? [f.departmentId] : []),
    query(`SELECT COUNT(*)::int AS c FROM departments WHERE is_active=TRUE`),
    query(`SELECT a.created_at FROM applications a ${appWhere} ORDER BY a.created_at ASC`, appValues),
    query(`SELECT d.name AS department_name, COUNT(a.id)::int AS applications
           FROM departments d LEFT JOIN applications a ON a.department_id=d.id
           ${f.departmentId ? "WHERE d.id=$1" : ""} GROUP BY d.name ORDER BY applications DESC`,
      f.departmentId ? [f.departmentId] : []),
    query(`SELECT v.title AS vacancy_title, v.id AS vacancy_id, COUNT(a.id)::int AS applications
           FROM vacancies v LEFT JOIN applications a ON a.vacancy_id=v.id
           ${f.departmentId ? "WHERE v.department_id=$1" : ""}
           GROUP BY v.title, v.id ORDER BY applications DESC LIMIT 20`,
      f.departmentId ? [f.departmentId] : []),
    query(`SELECT c.status, COUNT(*)::int AS c FROM candidates c ${candWhere} GROUP BY c.status`, candValues),
  ]);

  const stageCounts: Record<string, number> = Object.fromEntries(STAGES.map((s) => [s, 0]));
  for (const r of stageRows.rows) stageCounts[r.stage] = Number(r.c);
  const interviewCounts: Record<string, number> = {};
  for (const r of interviewRows.rows) interviewCounts[r.status] = Number(r.c);
  const scheduled = (interviewCounts.scheduled || 0) + (interviewCounts.pending || 0) + (interviewCounts.in_progress || 0);
  const completed = interviewCounts.completed || 0;
  const totalInterviews = Object.values(interviewCounts).reduce((a, b) => a + b, 0);
  const underReview = stageCounts.application_review + stageCounts.hr_review;
  const pendingHrDecisions = stageCounts.hr_review + stageCounts.round2_completed;

  return {
    totals: {
      totalCandidates: Number(totalCandidates.rows[0].c),
      newCandidatesInRange: Number(newCandidates.rows[0].c),
      totalApplications: Number(totalApplications.rows[0].c),
      scheduledInterviews: scheduled,
      completedInterviews: completed,
      totalInterviews,
      shortlisted: stageCounts.shortlisted,
      rejected: stageCounts.rejected,
      selected: stageCounts.selected + stageCounts.offer_released + stageCounts.offer_accepted + stageCounts.joined,
      joined: stageCounts.joined,
      underReview,
      pendingHrDecisions,
      openVacancies: Number(openVacancies.rows[0].c),
      totalOpenings: Number(openVacancies.rows[0].openings),
      activeDepartments: Number(activeDepartments.rows[0].c),
    },
    charts: {
      applicationsOverTime: bucketByDay(appDates.rows as any),
      monthlyTrend: bucketByMonth(appDates.rows as any),
      departmentWise: deptRows.rows,
      vacancyWise: vacancyRows.rows,
      interviewCompletionRate: totalInterviews
        ? Math.round((completed / totalInterviews) * 10000) / 100 : 0,
      funnelByStage: STAGES.map((stage) => ({ stage, count: stageCounts[stage] })),
      statusDistribution: statusRows.rows,
      stageDistribution: stageRows.rows,
    },
    filters: f,
  };
}

/** GET /api/dashboard/overview?from&to&departmentId&vacancyId */
router.get("/overview", asyncHandler(async (req, res) => {
  const data = await overview(filters(req));
  res.json({ success: true, data });
}));

/** GET /api/dashboard/stats — legacy shape, now derived from real aggregates. */
router.get("/stats", asyncHandler(async (req, res) => {
  const [candidates, interviews, questions, domains, data] = await Promise.all([
    query(`SELECT COUNT(*)::int AS c FROM candidates`),
    query(`SELECT COUNT(*)::int AS c FROM interviews`),
    query(`SELECT COUNT(*)::int AS c FROM questions WHERE is_active=TRUE`),
    query(`SELECT COUNT(*)::int AS c FROM domains WHERE is_active=TRUE`),
    overview(filters(req)),
  ]);
  res.json({
    success: true,
    data: {
      ...data.totals,
      totalCandidates: Number(candidates.rows[0].c),
      totalInterviews: Number(interviews.rows[0].c),
      activeQuestions: Number(questions.rows[0].c),
      activeDomains: Number(domains.rows[0].c),
    },
  });
}));

export default router;
