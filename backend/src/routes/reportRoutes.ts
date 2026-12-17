import { Router } from "express";
import { query } from "../config/database.js";
import { audit, requireAuth, requireRole } from "../lib/auth.js";
import { HttpError, asyncHandler, optStr } from "../lib/utils.js";
import { toCsv } from "../lib/csv.js";
import { toXlsx } from "../lib/xlsx.js";

const router = Router();
router.use(requireAuth);
router.use(requireRole("super_admin", "hr_admin", "hr_executive", "department_manager"));

export const REPORT_TYPES = [
  "candidates", "departments", "vacancies", "interview-performance",
  "selected", "rejected", "pending-interviews", "sources", "monthly-hiring",
] as const;

async function reportRows(type: string, f: { from: string | null; to: string | null; departmentId: string | null }) {
  const values: unknown[] = [];
  const cond = (sql: string, v: unknown) => { values.push(v); return sql.replace("?", `$${values.length}`); };
  switch (type) {
    case "candidates": {
      const conds: string[] = [];
      if (f.from) conds.push(cond("c.created_at >= ?", f.from));
      if (f.to) conds.push(cond("c.created_at <= ?", f.to));
      if (f.departmentId) conds.push(cond("c.preferred_department_id = ?", f.departmentId));
      const r = await query(
        `SELECT c.candidate_code, c.full_name, c.phone, c.email, c.district, c.education,
                c.experience_years, c.status, c.source, c.current_stage,
                d.name AS preferred_department, c.created_at
         FROM candidates c LEFT JOIN departments d ON d.id=c.preferred_department_id
         ${conds.length ? `WHERE ${conds.join(" AND ")}` : ""}
         ORDER BY c.created_at DESC LIMIT 10000`, values);
      return r.rows;
    }
    case "departments": {
      const r = await query(
        `SELECT d.name AS department_name, d.is_active,
           COALESCE(vc.c,0)::int AS open_vacancies,
           COALESCE(vc.openings,0)::int AS total_openings,
           COALESCE(ac.c,0)::int AS applications,
           COALESCE(ac.joined,0)::int AS joined,
           COALESCE(ac.rejected,0)::int AS rejected
         FROM departments d
         LEFT JOIN (SELECT department_id, COUNT(*)::int AS c, COALESCE(SUM(openings),0)::int AS openings
                    FROM vacancies WHERE status='published' GROUP BY department_id) vc ON vc.department_id=d.id
         LEFT JOIN (SELECT department_id, COUNT(*)::int AS c,
                      COALESCE(SUM(CASE WHEN stage='joined' THEN 1 ELSE 0 END),0)::int AS joined,
                      COALESCE(SUM(CASE WHEN stage='rejected' THEN 1 ELSE 0 END),0)::int AS rejected
                    FROM applications GROUP BY department_id) ac ON ac.department_id=d.id
         ${f.departmentId ? "WHERE d.id=$1" : ""} ORDER BY d.name`,
        f.departmentId ? [f.departmentId] : []);
      return r.rows;
    }
    case "vacancies": {
      const conds: string[] = [];
      if (f.from) conds.push(cond("v.created_at >= ?", f.from));
      if (f.to) conds.push(cond("v.created_at <= ?", f.to));
      if (f.departmentId) conds.push(cond("v.department_id = ?", f.departmentId));
      const r = await query(
        `SELECT v.code, v.title, d.name AS department_name, jr.name AS job_role_name,
                v.status, v.openings,
                COALESCE(ac.c,0)::int AS applications,
                COALESCE(ac.joined,0)::int AS joined,
                v.published_at, v.closing_date, v.created_at
         FROM vacancies v
         LEFT JOIN departments d ON d.id=v.department_id
         LEFT JOIN job_roles jr ON jr.id=v.job_role_id
         LEFT JOIN (SELECT vacancy_id, COUNT(*)::int AS c,
                      COALESCE(SUM(CASE WHEN stage='joined' THEN 1 ELSE 0 END),0)::int AS joined
                    FROM applications GROUP BY vacancy_id) ac ON ac.vacancy_id=v.id
         ${conds.length ? `WHERE ${conds.join(" AND ")}` : ""}
         ORDER BY v.created_at DESC LIMIT 10000`, values);
      return r.rows;
    }
    case "interview-performance": {
      const conds: string[] = [];
      if (f.from) conds.push(cond("i.created_at >= ?", f.from));
      if (f.to) conds.push(cond("i.created_at <= ?", f.to));
      if (f.departmentId) conds.push(cond("i.department_id = ?", f.departmentId));
      const r = await query(
        `SELECT c.candidate_code, c.full_name, d.name AS department_name, i.status AS interview_status,
                i.scheduled_at, i.completed_at, u.name AS interviewer_name,
                ie.method, ie.overall_score, ie.recommendation
         FROM interviews i
         JOIN candidates c ON c.id=i.candidate_id
         LEFT JOIN departments d ON d.id=i.department_id
         LEFT JOIN users u ON u.id=i.interviewer_id
         LEFT JOIN interview_evaluations ie ON ie.interview_id=i.id
         ${conds.length ? `WHERE ${conds.join(" AND ")}` : ""}
         ORDER BY i.created_at DESC LIMIT 10000`, values);
      return r.rows;
    }
    case "selected":
    case "rejected": {
      const stages = type === "selected"
        ? ["selected", "offer_released", "offer_accepted", "joined"] : ["rejected"];
      const placeholders = stages.map((_, i) => `$${i + 1}`).join(",");
      const vals: unknown[] = [...stages];
      let extra = "";
      if (f.departmentId) { vals.push(f.departmentId); extra = `AND a.department_id=$${vals.length}`; }
      if (f.from) { vals.push(f.from); extra += ` AND a.updated_at >= $${vals.length}`; }
      if (f.to) { vals.push(f.to); extra += ` AND a.updated_at <= $${vals.length}`; }
      const r = await query(
        `SELECT c.candidate_code, c.full_name, c.phone, c.email, a.stage,
                v.title AS vacancy_title, d.name AS department_name, a.applied_at, a.updated_at
         FROM applications a
         JOIN candidates c ON c.id=a.candidate_id
         LEFT JOIN vacancies v ON v.id=a.vacancy_id
         LEFT JOIN departments d ON d.id=a.department_id
         WHERE a.stage IN (${placeholders}) ${extra}
         ORDER BY a.updated_at DESC LIMIT 10000`, vals);
      return r.rows;
    }
    case "pending-interviews": {
      const conds: string[] = ["i.status IN ('scheduled','pending','in_progress')"];
      if (f.departmentId) conds.push(cond("i.department_id = ?", f.departmentId));
      if (f.from) conds.push(cond("i.scheduled_at >= ?", f.from));
      if (f.to) conds.push(cond("i.scheduled_at <= ?", f.to));
      const r = await query(
        `SELECT c.candidate_code, c.full_name, c.phone, d.name AS department_name,
                i.status, i.scheduled_at, i.mode, i.location, u.name AS interviewer_name
         FROM interviews i
         JOIN candidates c ON c.id=i.candidate_id
         LEFT JOIN departments d ON d.id=i.department_id
         LEFT JOIN users u ON u.id=i.interviewer_id
         WHERE ${conds.join(" AND ")}
         ORDER BY i.scheduled_at ASC NULLS LAST LIMIT 10000`, values);
      return r.rows;
    }
    case "sources": {
      const conds: string[] = [];
      if (f.from) conds.push(cond("created_at >= ?", f.from));
      if (f.to) conds.push(cond("created_at <= ?", f.to));
      const r = await query(
        `SELECT source, COUNT(*)::int AS candidates FROM candidates
         ${conds.length ? `WHERE ${conds.join(" AND ")}` : ""}
         GROUP BY source ORDER BY candidates DESC`, values);
      return r.rows;
    }
    case "monthly-hiring": {
      const conds: string[] = [];
      if (f.departmentId) conds.push(cond("a.department_id = ?", f.departmentId));
      const r = await query(
        `SELECT a.created_at, a.stage FROM applications a
         ${conds.length ? `WHERE ${conds.join(" AND ")}` : ""} ORDER BY a.created_at ASC`, values);
      const map = new Map<string, Record<string, number>>();
      for (const row of r.rows) {
        const month = new Date(row.created_at).toISOString().slice(0, 7);
        const entry = map.get(month) || { applications: 0, joined: 0, rejected: 0, selected: 0 };
        entry.applications++;
        if (row.stage === "joined") entry.joined++;
        if (row.stage === "rejected") entry.rejected++;
        if (["selected", "offer_released", "offer_accepted"].includes(row.stage)) entry.selected++;
        map.set(month, entry);
      }
      return [...map.entries()].sort().map(([month, v]) => ({ month, ...v }));
    }
    default:
      throw new HttpError(404, `Unknown report type. Available: ${REPORT_TYPES.join(", ")}`);
  }
}

/** GET /api/reports/:type?format=json|csv|xlsx&from&to&departmentId */
router.get("/:type", asyncHandler(async (req, res) => {
  const type = String(req.params.type);
  if (!REPORT_TYPES.includes(type as any))
    throw new HttpError(404, `Unknown report type. Available: ${REPORT_TYPES.join(", ")}`);
  const departmentId = req.user!.role === "department_manager"
    ? req.user!.departmentId : optStr(req.query as any, "departmentId");
  const rows = await reportRows(type, {
    from: optStr(req.query as any, "from"), to: optStr(req.query as any, "to"), departmentId,
  });
  const format = String(req.query.format || "json").toLowerCase();
  await audit(req, "report.generate", "report", type, { format, rows: rows.length });
  if (format === "csv") {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${type}.csv"`);
    res.send(toCsv(rows));
    return;
  }
  if (format === "xlsx") {
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${type}.xlsx"`);
    res.send(toXlsx(rows, undefined, type.slice(0, 31)));
    return;
  }
  if (format !== "json") throw new HttpError(400, "format must be json, csv or xlsx");
  res.json({ success: true, data: rows, total: rows.length, reportType: type });
}));

export default router;
