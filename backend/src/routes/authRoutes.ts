import { Router } from "express";
import { createHash, randomBytes } from "crypto";
import { query } from "../config/database.js";
import { env, smtpConfigured } from "../config/env.js";
import {
  audit, hashPassword, notify, requireAuth, signJwt, verifyPassword, type AuthUser,
} from "../lib/auth.js";
import {
  HttpError, asyncHandler, findDuplicateCandidate, isEmail, nextCandidateCode,
  normalizeEmail, normalizePhone, optStr, reqStr, str,
} from "../lib/utils.js";
import { sendMail } from "../lib/mail.js";

const router = Router();

function publicUser(row: Record<string, any>): Record<string, unknown> {
  const { password_hash, ...rest } = row;
  return rest;
}
function toAuthUser(row: Record<string, any>): AuthUser {
  return {
    id: row.id, email: row.email, name: row.name, role: row.role,
    candidateId: row.candidate_id ?? null, departmentId: row.department_id ?? null,
  };
}

/** POST /api/auth/register — candidate self-registration (links/creates candidate). */
router.post("/register", asyncHandler(async (req, res) => {
  const body = req.body ?? {};
  const name = reqStr(body, "name", "fullName");
  const email = normalizeEmail(reqStr(body, "email"))!;
  const password = reqStr(body, "password");
  if (!isEmail(email)) throw new HttpError(400, "Valid email is required");
  if (password.length < 8) throw new HttpError(400, "Password must be at least 8 characters");
  const phone = normalizePhone(optStr(body, "phone"));

  const existingUser = await query(`SELECT id FROM users WHERE lower(email)=$1`, [email]);
  if (existingUser.rows.length) throw new HttpError(409, "An account with this email already exists");

  // Link an existing candidate record (same email/phone, not yet linked) or create one.
  let candidate = await findDuplicateCandidate(phone, email);
  if (candidate) {
    const linked = await query(`SELECT user_id FROM candidates WHERE id=$1`, [candidate.id]);
    if (linked.rows[0]?.user_id) {
      throw new HttpError(409, "This phone/email is already linked to an account", {
        existingCandidateId: candidate.id, existingCandidateCode: candidate.candidate_code,
      });
    }
  } else {
    const code = await nextCandidateCode();
    const created = await query(
      `INSERT INTO candidates (candidate_code, full_name, phone, email, source, current_stage, consent_data_processing, consent_at)
       VALUES ($1,$2,$3,$4,'self_register','applied',$5, CASE WHEN $5 THEN NOW() ELSE NULL END) RETURNING *`,
      [code, name, phone, email, body.consentDataProcessing === true]
    );
    candidate = created.rows[0];
  }

  const userRes = await query(
    `INSERT INTO users (name, email, password_hash, role, phone, candidate_id)
     VALUES ($1,$2,$3,'candidate',$4,$5) RETURNING *`,
    [name, email, hashPassword(password), phone, candidate!.id]
  );
  await query(`UPDATE candidates SET user_id=$1, updated_at=NOW() WHERE id=$2`,
    [userRes.rows[0].id, candidate!.id]);
  const user = toAuthUser(userRes.rows[0]);
  await audit({ ...req, user } as any, "auth.register", "user", user.id, { email });
  await notify({ roles: ["hr_admin", "hr_executive"], candidateId: candidate!.id as string,
    type: "candidate_registered", title: "New candidate registered",
    message: `${name} registered as a candidate.`, link: `/candidates/${candidate!.id}` });
  res.status(201).json({
    success: true,
    data: { user: publicUser(userRes.rows[0]), candidateId: candidate!.id, token: signJwt(user) },
  });
}));

/** POST /api/auth/login */
router.post("/login", asyncHandler(async (req, res) => {
  const email = normalizeEmail(reqStr(req.body ?? {}, "email"))!;
  const password = reqStr(req.body ?? {}, "password");
  const r = await query(`SELECT * FROM users WHERE lower(email)=$1`, [email]);
  const row = r.rows[0];
  if (!row || !verifyPassword(password, row.password_hash)) {
    await audit(null, "auth.login_failed", "user", null, { email });
    throw new HttpError(401, "Invalid email or password");
  }
  if (!row.is_active) throw new HttpError(403, "Account is disabled. Contact HR/admin.");
  await query(`UPDATE users SET last_login_at=NOW() WHERE id=$1`, [row.id]);
  const user = toAuthUser(row);
  await audit({ ...req, user } as any, "auth.login", "user", user.id, { email });
  res.json({ success: true, data: { user: publicUser(row), token: signJwt(user) } });
}));

/** GET /api/auth/me */
router.get("/me", requireAuth, asyncHandler(async (req, res) => {
  const r = await query(`SELECT * FROM users WHERE id=$1`, [req.user!.id]);
  if (!r.rows.length) throw new HttpError(404, "User not found");
  let candidate = null;
  if (r.rows[0].candidate_id) {
    const c = await query(`SELECT * FROM candidates WHERE id=$1`, [r.rows[0].candidate_id]);
    candidate = c.rows[0] ?? null;
  }
  res.json({ success: true, data: { user: publicUser(r.rows[0]), candidate } });
}));

/** POST /api/auth/forgot-password — generic response, hashed token with expiry. */
router.post("/forgot-password", asyncHandler(async (req, res) => {
  const email = normalizeEmail(str(req.body?.email));
  const meta: Record<string, unknown> = { emailSent: false, smtpConfigured: smtpConfigured() };
  if (email && isEmail(email)) {
    const r = await query(`SELECT * FROM users WHERE lower(email)=$1 AND is_active=TRUE`, [email]);
    if (r.rows.length) {
      const token = randomBytes(32).toString("hex");
      const tokenHash = createHash("sha256").update(token).digest("hex");
      await query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES ($1,$2, NOW() + INTERVAL '1 hour')`,
        [r.rows[0].id, tokenHash]
      );
      if (smtpConfigured()) {
        const mail = await sendMail(email, "Mill Recruitment AI — password reset",
          `Use this token within 1 hour to reset your password:\n\n${token}\n\nIf you did not request this, ignore this email.`);
        meta.emailSent = mail.sent;
        if (!mail.sent) meta.emailError = mail.reason;
      }
      await audit(null, "auth.forgot_password", "user", r.rows[0].id, { email });
      // Non-production only: expose token so local/demo flow is testable.
      // Never exposed in production; there email (SMTP) is the only channel.
      if (!env.isProduction) meta.resetToken = token;
    }
  }
  res.json({
    success: true,
    message: "If an account exists for this email, password reset instructions have been sent.",
    meta,
  });
}));

/** POST /api/auth/reset-password */
router.post("/reset-password", asyncHandler(async (req, res) => {
  const token = reqStr(req.body ?? {}, "token");
  const password = reqStr(req.body ?? {}, "password", "newPassword");
  if (password.length < 8) throw new HttpError(400, "Password must be at least 8 characters");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const r = await query(
    `SELECT * FROM password_reset_tokens
     WHERE token_hash=$1 AND used_at IS NULL AND expires_at > NOW()`,
    [tokenHash]
  );
  if (!r.rows.length) throw new HttpError(400, "Reset token is invalid or expired");
  await query(`UPDATE users SET password_hash=$1, updated_at=NOW() WHERE id=$2`,
    [hashPassword(password), r.rows[0].user_id]);
  await query(`UPDATE password_reset_tokens SET used_at=NOW() WHERE id=$1`, [r.rows[0].id]);
  await audit(null, "auth.reset_password", "user", r.rows[0].user_id, {});
  res.json({ success: true, message: "Password reset successfully. Please log in." });
}));

/** POST /api/auth/logout — stateless JWT ack (client discards token). */
router.post("/logout", requireAuth, asyncHandler(async (req, res) => {
  await audit(req, "auth.logout", "user", req.user!.id, {});
  res.json({ success: true, message: "Logged out" });
}));

export default router;
