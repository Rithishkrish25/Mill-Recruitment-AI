import { Router } from "express";
import { query } from "../config/database.js";
import { audit, optionalAuth, requireAuth, requireRole } from "../lib/auth.js";
import { asyncHandler, optStr, reqStr } from "../lib/utils.js";

/**
 * Legacy domains API (kept for backward compatibility).
 * `domains` is the legacy mirror of `departments`; writes here also create
 * the matching department so both stay in sync. New code should use
 * /api/departments.
 */
const router = Router();

router.get("/", optionalAuth, asyncHandler(async (_req, res) => {
  const r = await query(`SELECT * FROM domains WHERE is_active=TRUE ORDER BY created_at DESC`);
  res.json({ success: true, data: r.rows });
}));

router.post("/", requireAuth, requireRole("super_admin", "hr_admin", "hr_executive"),
  asyncHandler(async (req, res) => {
    const name = reqStr(req.body ?? {}, "name");
    const description = optStr(req.body, "description");
    const r = await query(
      `INSERT INTO domains (name, description) VALUES ($1,$2)
       ON CONFLICT (name) DO UPDATE SET description=EXCLUDED.description, is_active=TRUE
       RETURNING *`,
      [name, description]
    );
    await query(
      `INSERT INTO departments (name, description) VALUES ($1,$2)
       ON CONFLICT (name) DO UPDATE SET is_active=TRUE`,
      [name, description]
    );
    await audit(req, "domain.create", "domain", r.rows[0].id, { name });
    res.status(201).json({ success: true, data: r.rows[0] });
  }));

export default router;
