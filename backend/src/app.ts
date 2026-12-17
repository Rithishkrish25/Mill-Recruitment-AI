import express from "express";
import type { NextFunction, Request, Response } from "express";
import cors from "cors";
import { env } from "./config/env.js";
import pool from "./config/database.js";
import { errorHandler } from "./lib/utils.js";

import authRoutes from "./routes/authRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import departmentRoutes from "./routes/departmentRoutes.js";
import jobRoleRoutes from "./routes/jobRoleRoutes.js";
import domainRoutes from "./routes/domainRoutes.js";
import vacancyRoutes from "./routes/vacancyRoutes.js";
import candidateRoutes from "./routes/candidateRoutes.js";
import applicationRoutes from "./routes/applicationRoutes.js";
import interviewRoutes from "./routes/interviewRoutes.js";
import interviewRoundRoutes from "./routes/interviewRoundRoutes.js";
import candidateAnswerRoutes from "./routes/candidateAnswerRoutes.js";
import evaluationRoutes from "./routes/evaluationRoutes.js";
import questionRoutes from "./routes/questionRoutes.js";
import roundOneRoutes from "./routes/roundOneRoutes.js";
import roundTwoRoutes from "./routes/roundTwoRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import reportRoutes from "./routes/reportRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import onboardingRoutes from "./routes/onboardingRoutes.js";
import auditRoutes from "./routes/auditRoutes.js";
import aiRoutes from "./routes/aiRoutes.js";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

/* Security headers (no helmet dependency). */
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-XSS-Protection", "0");
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  if (env.isProduction) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});

/* CORS allowlist: CORS_ORIGIN comma-separated. In non-production with no
 * allowlist configured, reflect any origin for local dev convenience.
 * In production with no allowlist, cross-origin browser calls are denied. */
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true); // same-origin / non-browser
      if (env.corsOrigins.length) {
        return callback(null, env.corsOrigins.includes(origin));
      }
      return callback(null, !env.isProduction);
    },
    credentials: true,
  })
);

/* In-memory rate limiting (per IP; auth endpoints stricter). */
const buckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(max: number, windowMs: number, keyPrefix: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${keyPrefix}:${req.ip}`;
    const now = Date.now();
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt < now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    bucket.count++;
    if (bucket.count > max) {
      res.status(429).json({ success: false, message: "Too many requests. Please try again later." });
      return;
    }
    next();
  };
}
app.use("/api/auth", rateLimit(env.authRateLimitMax, 15 * 60 * 1000, "auth"));
app.use("/api", rateLimit(env.rateLimitMax, 15 * 60 * 1000, "api"));

app.use(express.json({ limit: "2mb" }));
app.use(express.text({ type: "text/csv", limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "2mb" }));

/* NOTE: candidate photos/documents are NOT served statically anymore.
 * The old public /uploads static mount is removed; files are only
 * available via auth-checked routes (GET /api/candidates/:id/photo,
 * GET /api/candidates/:id/documents/:docId/download). */

app.get("/api/health", async (_req, res) => {
  try {
    const result = await pool.query("SELECT NOW() AS now");
    res.json({
      status: "ok",
      message: "Mill Recruitment AI API is running",
      database: env.allowInMemoryDb ? "in-memory (test/demo only)" : "connected",
      time: result.rows[0].now,
    });
  } catch (error) {
    console.error("Database connection error:", error);
    res.status(500).json({ status: "error", message: "Database connection failed" });
  }
});

app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/departments", departmentRoutes);
app.use("/api/job-roles", jobRoleRoutes);
app.use("/api/domains", domainRoutes);
app.use("/api/vacancies", vacancyRoutes);
app.use("/api/candidates", candidateRoutes);
app.use("/api/applications", applicationRoutes);
app.use("/api/interviews", interviewRoutes);
app.use("/api/interview-rounds", interviewRoundRoutes);
app.use("/api/candidate-answers", candidateAnswerRoutes);
app.use("/api/evaluations", evaluationRoutes);
app.use("/api/questions", questionRoutes);
app.use("/api/round-one", roundOneRoutes);
app.use("/api/round-two", roundTwoRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/onboarding", onboardingRoutes);
app.use("/api/audit-logs", auditRoutes);
app.use("/api/ai", aiRoutes);

app.use("/api", (_req, res) => {
  res.status(404).json({ success: false, message: "API route not found" });
});
app.use(errorHandler);

export default app;
