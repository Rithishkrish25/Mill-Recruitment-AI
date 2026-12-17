import net from "net";
import tls from "tls";
import { env, smtpConfigured } from "../config/env.js";

/**
 * Minimal SMTP sender (built-ins only). Email is sent ONLY when SMTP_*
 * env vars are configured; otherwise this honestly reports not-sent.
 * Supports plain + STARTTLS-less implicit TLS (SMTP_SECURE=true, port 465)
 * and AUTH LOGIN. Not verified against a live SMTP server in this build.
 */
export async function sendMail(
  to: string,
  subject: string,
  text: string
): Promise<{ sent: boolean; reason?: string }> {
  if (!smtpConfigured()) return { sent: false, reason: "SMTP not configured" };
  const timeoutMs = 10000;
  return new Promise((resolve) => {
    const socket: net.Socket = env.smtpSecure
      ? tls.connect(env.smtpPort, env.smtpHost, { servername: env.smtpHost })
      : net.connect(env.smtpPort, env.smtpHost);
    socket.setTimeout(timeoutMs);
    let buffer = "";
    const steps: string[] = [
      `EHLO mill-recruitment.local`,
      ...(env.smtpUser
        ? ["AUTH LOGIN", Buffer.from(env.smtpUser).toString("base64"),
           Buffer.from(env.smtpPass).toString("base64")]
        : []),
      `MAIL FROM:<${env.smtpFrom}>`,
      `RCPT TO:<${to}>`,
      "DATA",
    ];
    let step = 0;
    let dataSent = false;
    const finish = (r: { sent: boolean; reason?: string }) => {
      try { socket.write("QUIT\r\n"); socket.end(); } catch { /* noop */ }
      resolve(r);
    };
    socket.on("timeout", () => finish({ sent: false, reason: "SMTP timeout" }));
    socket.on("error", (e) => resolve({ sent: false, reason: `SMTP error: ${e.message}` }));
    socket.on("data", (chunk) => {
      buffer += chunk.toString();
      if (!/\r\n$/.test(buffer)) return;
      const lines = buffer.trim().split("\r\n");
      buffer = "";
      const last = lines[lines.length - 1] || "";
      const code = Number(last.slice(0, 3));
      if (code >= 400) return finish({ sent: false, reason: `SMTP ${last}` });
      if (dataSent) {
        if (code === 250) return finish({ sent: true });
        return;
      }
      if (step < steps.length) {
        const cmd = steps[step++]!;
        socket.write(cmd + "\r\n");
        if (cmd === "DATA") {
          // next 354 triggers body send below via step overflow handling
        }
        return;
      }
      if (code === 354) {
        const body = [
          `From: ${env.smtpFrom}`, `To: ${to}`, `Subject: ${subject}`,
          "Content-Type: text/plain; charset=utf-8", "", text, ".",
        ].join("\r\n");
        dataSent = true;
        socket.write(body + "\r\n");
      }
    });
  });
}
