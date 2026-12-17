import { Router } from "express";
import { aiConfigured, env, smtpConfigured } from "../config/env.js";
import { optionalAuth } from "../lib/auth.js";

const router = Router();

/**
 * GET /api/ai/status — honest AI configuration status.
 * configured=false means the deterministic rubric is used; no AI is claimed.
 */
router.get("/status", optionalAuth, (_req, res) => {
  res.json({
    success: true,
    data: {
      configured: aiConfigured(),
      provider: aiConfigured() ? env.aiProvider || "openai-compatible" : null,
      model: aiConfigured() ? env.aiModel : null,
      evaluationMethod: aiConfigured() ? "llm_with_rubric_fallback" : "rubric",
      emailConfigured: smtpConfigured(),
    },
  });
});

export default router;
