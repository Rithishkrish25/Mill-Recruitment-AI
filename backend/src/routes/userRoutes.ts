import { Router } from "express";
import { query } from "../config/database.js";
import { audit, hashPassword, requireAuth, requireRole, ROLES } from "../lib/auth.js";
import { HttpError, asyncHandler, isEmail, normalizeEmail, optStr, paged, pagination, reqStr, requireUuid } from "../lib/utils.js";

const router = Router();
router.use(requireAuth);

const pub = (row: Record<string, any>) => {
  const { password_hash, ...rest } = row;
  return rest;
};

/** GET /api/users — super_admin full; hr_admin read (excludes super_admin rows). */
router.get("/", requireRole("super_admin", "hr_admin"), asyncHandler(async (req, res) => {
  const p = pagination(req);
  const where: string[] = [];
  const values: unknown[] = [];
  if (req.user!.role === "hr_admin") where.push(`role <> 'super_admin'`);
  if (req.query.role) { values.push(String(req.query.role)); where.push(`role=$${values.length}`); }
  if (req.query.search) {
    values.push(`%${String(req.query.search)}%`);
    where.push(`(name ILIKE $${values.length} OR email ILIKE $${values.length})`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = await query(`SELECT COUNT(*)::int AS c FROM users ${whereSql}`, values);
  const r = await query(
    `SELECT * FROM users ${whereSql} ORDER BY created_at DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    [...values, p.pageSize, p.offset]
  );
  paged(res, r.rows.map(pub), Number(total.rows[0].c), p);
}));

router.get("/:id", requireRole("super_admin", "hr_admin"), asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const r = await query(`SELECT * FROM users WHERE id=$1`, [id]);
  if (!r.rows.length) throw new HttpError(404, "User not found");
  if (req.user!.role === "hr_admin" && r.rows[0].role === "super_admin")
    throw new HttpError(403, "Insufficient role");
  res.json({ success: true, data: pub(r.rows[0]) });
}));

/** POST /api/users — super_admin only. */
router.post("/", requireRole("super_admin"), asyncHandler(async (req, res) => {
  const body = req.body ?? {};
  const name = reqStr(body, "name");
  const email = normalizeEmail(reqStr(body, "email"))!;
  const password = reqStr(body, "password");
  const role = reqStr(body, "role");
  if (!isEmail(email)) throw new HttpError(400, "Valid email is required");
  if (password.length < 8) throw new HttpError(400, "Password must be at least 8 characters");
  if (!ROLES.includes(role as any)) throw new HttpError(400, `role must be one of: ${ROLES.join(", ")}`);
  const r = await query(
    `INSERT INTO users (name, email, password_hash, role, department_id, candidate_id, phone)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [name, email, hashPassword(password), role,
     optStr(body, "departmentId", "department_id"), optStr(body, "candidateId", "candidate_id"),
     optStr(body, "phone")]
  );
  await audit(req, "user.create", "user", r.rows[0].id, { email, role });
  res.status(201).json({ success: true, data: pub(r.rows[0]) });
}));

router.patch("/:id", requireRole("super_admin"), asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const body = req.body ?? {};
  const sets: string[] = [];
  const values: unknown[] = [];
  const add = (col: string, val: unknown) => { values.push(val); sets.push(`${col}=$${values.length}`); };
  if (body.name !== undefined) add("name", reqStr(body, "name"));
  if (body.role !== undefined) {
    if (!ROLES.includes(body.role)) throw new HttpError(400, `role must be one of: ${ROLES.join(", ")}`);
    add("role", body.role);
  }
  if (body.departmentId !== undefined || body.department_id !== undefined)
    add("department_id", optStr(body, "departmentId", "department_id"));
  if (body.phone !== undefined) add("phone", optStr(body, "phone"));
  if (body.isActive !== undefined) add("is_active", body.isActive === true);
  if (body.password !== undefined) {
    if (String(body.password).length < 8) throw new HttpError(400, "Password must be at least 8 characters");
    add("password_hash", hashPassword(String(body.password)));
  }
  if (!sets.length) throw new HttpError(400, "No updatable fields provided");
  values.push(id);
  const r = await query(
    `UPDATE users SET ${sets.join(", ")}, updated_at=NOW() WHERE id=$${values.length} RETURNING *`, values
  );
  if (!r.rows.length) throw new HttpError(404, "User not found");
  await audit(req, "user.update", "user", id, {});
  res.json({ success: true, data: pub(r.rows[0]) });
}));

/** DELETE /api/users/:id — deactivates (soft). ?hard=true hard-deletes (super_admin). */
router.delete("/:id", requireRole("super_admin"), asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  if (id === req.user!.id) throw new HttpError(400, "You cannot delete your own account");
  if (req.query.hard === "true") {
    const r = await query(`DELETE FROM users WHERE id=$1 RETURNING id`, [id]);
    if (!r.rows.length) throw new HttpError(404, "User not found");
    await audit(req, "user.delete_hard", "user", id, {});
    res.json({ success: true, message: "User deleted" });
    return;
  }
  const r = await query(`UPDATE users SET is_active=FALSE, updated_at=NOW() WHERE id=$1 RETURNING *`, [id]);
  if (!r.rows.length) throw new HttpError(404, "User not found");
  await audit(req, "user.deactivate", "user", id, {});
  res.json({ success: true, data: pub(r.rows[0]), message: "User deactivated" });
}));

export default router;
