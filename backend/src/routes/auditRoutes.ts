import { Router } from "express";
import { query } from "../config/database.js";
import { requireAuth, requireRole } from "../lib/auth.js";
import { Where, asyncHandler, optStr, paged, pagination } from "../lib/utils.js";

const router = Router();
router.use(requireAuth);
router.use(requireRole("super_admin", "hr_admin"));

/** GET /api/audit-logs?action=&entity=&userId=&from=&to= */
router.get("/", asyncHandler(async (req, res) => {
  const w = new Where();
  w.add("action = ?", optStr(req.query as any, "action"));
  w.add("entity = ?", optStr(req.query as any, "entity"));
  w.add("user_id = ?", optStr(req.query as any, "userId"));
  w.add("entity_id = ?", optStr(req.query as any, "entityId"));
  if (req.query.from) w.add("created_at >= ?", String(req.query.from));
  if (req.query.to) w.add("created_at <= ?", String(req.query.to));
  const total = await query(`SELECT COUNT(*)::int AS c FROM audit_logs ${w.sql()}`, w.values);
  const p = pagination(req, 50);
  const r = await query(
    `SELECT * FROM audit_logs ${w.sql()} ORDER BY created_at DESC
     LIMIT $${w.values.length + 1} OFFSET $${w.values.length + 2}`,
    [...w.values, p.pageSize, p.offset]
  );
  paged(res, r.rows, Number(total.rows[0].c), p);
}));

export default router;
