import { Router } from "express";
import { query } from "../config/database.js";
import { requireAuth } from "../lib/auth.js";
import { HttpError, asyncHandler, paged, pagination, requireUuid } from "../lib/utils.js";

const router = Router();
router.use(requireAuth);

/** GET /api/notifications?unreadOnly=true — for current user / role-addressed rows. */
router.get("/", asyncHandler(async (req, res) => {
  const p = pagination(req, 50);
  const unread = req.query.unreadOnly === "true" ? "AND is_read=FALSE" : "";
  const total = await query(
    `SELECT COUNT(*)::int AS c FROM notifications
     WHERE (user_id=$1 OR (user_id IS NULL AND recipient_role=$2)) ${unread}`,
    [req.user!.id, req.user!.role]
  );
  const unreadCount = await query(
    `SELECT COUNT(*)::int AS c FROM notifications
     WHERE (user_id=$1 OR (user_id IS NULL AND recipient_role=$2)) AND is_read=FALSE`,
    [req.user!.id, req.user!.role]
  );
  const r = await query(
    `SELECT * FROM notifications
     WHERE (user_id=$1 OR (user_id IS NULL AND recipient_role=$2)) ${unread}
     ORDER BY created_at DESC LIMIT $3 OFFSET $4`,
    [req.user!.id, req.user!.role, p.pageSize, p.offset]
  );
  res.json({
    success: true, data: r.rows, total: Number(total.rows[0].c),
    unreadCount: Number(unreadCount.rows[0].c), page: p.page, pageSize: p.pageSize,
  });
}));

router.patch("/read-all", asyncHandler(async (req, res) => {
  const r = await query(
    `UPDATE notifications SET is_read=TRUE, read_at=NOW()
     WHERE user_id=$1 AND is_read=FALSE RETURNING id`, [req.user!.id]
  );
  res.json({ success: true, data: { markedRead: r.rows.length } });
}));

router.patch("/:id/read", asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id, "id");
  const r = await query(
    `UPDATE notifications SET is_read=TRUE, read_at=NOW()
     WHERE id=$1 AND (user_id=$2 OR (user_id IS NULL AND recipient_role=$3)) RETURNING *`,
    [id, req.user!.id, req.user!.role]
  );
  if (!r.rows.length) throw new HttpError(404, "Notification not found");
  res.json({ success: true, data: r.rows[0] });
}));

export default router;
