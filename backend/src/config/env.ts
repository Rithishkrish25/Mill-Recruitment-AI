import dotenv from "dotenv";
import path from "path";

dotenv.config();

const bool = (v: string | undefined, d = false) =>
  v === undefined ? d : ["1", "true", "yes"].includes(v.toLowerCase());

export const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  isProduction: (process.env.NODE_ENV || "development") === "production",
  port: Number(process.env.PORT || 5000),
  databaseUrl: process.env.DATABASE_URL || "",
  allowInMemoryDb: bool(process.env.ALLOW_INMEMORY_DB),
  corsOrigins: (process.env.CORS_ORIGIN || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  jwtSecret: process.env.JWT_SECRET || "",
  jwtExpiresHours: Number(process.env.JWT_EXPIRES_HOURS || 24),
  uploadDir: process.env.UPLOAD_DIR
    ? path.resolve(process.env.UPLOAD_DIR)
    : path.resolve(process.cwd(), "storage"),
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 5),
  aiProvider: process.env.AI_PROVIDER || "",
  aiApiKey: process.env.AI_API_KEY || "",
  aiModel: process.env.AI_MODEL || "",
  aiBaseUrl: (process.env.AI_BASE_URL || "").replace(/\/$/, ""),
  smtpHost: process.env.SMTP_HOST || "",
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpUser: process.env.SMTP_USER || "",
  smtpPass: process.env.SMTP_PASS || "",
  smtpFrom: process.env.SMTP_FROM || process.env.SMTP_USER || "",
  smtpSecure: bool(process.env.SMTP_SECURE),
  rateLimitMax: Number(process.env.RATE_LIMIT_MAX || 600),
  authRateLimitMax: Number(process.env.AUTH_RATE_LIMIT_MAX || 60),
};

export function jwtSecret(): string {
  if (env.jwtSecret && env.jwtSecret !== "change-me") return env.jwtSecret;
  if (env.isProduction) {
    throw new Error("JWT_SECRET must be set to a strong value in production");
  }
  return "dev-only-insecure-jwt-secret-change-in-production";
}

export function assertRuntimeConfig(): void {
  if (env.isProduction && !env.databaseUrl && !env.allowInMemoryDb) {
    throw new Error("DATABASE_URL is required in production");
  }
  if (env.isProduction && env.allowInMemoryDb) {
    throw new Error("ALLOW_INMEMORY_DB must not be enabled in production");
  }
  jwtSecret();
}

export const aiConfigured = () =>
  Boolean(env.aiApiKey && env.aiModel && env.aiBaseUrl);
export const smtpConfigured = () => Boolean(env.smtpHost && env.smtpFrom);
