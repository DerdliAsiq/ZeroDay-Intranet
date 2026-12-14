import "dotenv/config";
import { sql } from "drizzle-orm";
import express from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { appRouter } from "../routers";
import { hashPassword } from "./auth";
import { adminSeedPasswordProblem } from "./password";
import { createContext } from "./context";
import { ENV } from "./env";
import {
  examStartIpLimiter,
  loginIpLimiter,
  loginLimiter,
  procedureNames,
  registrationIpLimiter,
  registrationLimiter,
  rejectBatchedAuth,
} from "./rateLimit";
import { serveStatic, setupVite } from "./vite";
import { ensureAdmin, getDb } from "../db";

// replaceQuestions: 300 sual × (5000 + 5×1000 simvol), Azərbaycan hərfləri UTF-8-də 2 bayt → ~6mb ola bilər.
const LARGE_BODY_PROCEDURES = new Set([
  "submissions.create",
  "exams.parseWord",
  "exams.replaceQuestions",
]);

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

function trustProxySetting(value: string | undefined): number | boolean {
  if (value === undefined || value.trim() === "") return 1;
  if (value === "true") return true;
  if (value === "false") return false;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : 1;
}

async function seedAdmin() {
  if (!ENV.adminEmail || !ENV.adminPassword) return;
  const problem = adminSeedPasswordProblem(ENV.adminPassword);
  if (problem) {
    console.error(
      `[Seed] admin skipped: ${problem}. Güçlü bir ADMIN_PASSWORD ayarlayın.`
    );
    return;
  }
  try {
    await getDb();
    await ensureAdmin(ENV.adminEmail, await hashPassword(ENV.adminPassword));
    console.log(`[Seed] admin ready: ${ENV.adminEmail}`);
  } catch (e) {
    console.error("[Seed] admin failed", e);
  }
}

async function startServer() {
  const app = express();
  const server = createServer(app);
  // Önündəki proxy sayı (Render: 1). Səhv dəyər rate limit və imtahan IP qaydasını X-Forwarded-For
  // ilə aldatmağa imkan verir; proxy'siz işlədəndə TRUST_PROXY=0 qoyun.
  app.set("trust proxy", trustProxySetting(process.env.TRUST_PROXY));
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains"
    );
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    // Dev'də Vite inline skript (HMR) istifadə edir, ona görə CSP yalnız production'da.
    if (process.env.NODE_ENV === "production")
      res.setHeader("Content-Security-Policy", CSP);
    next();
  });
  // 20MB fayl base64-də ~27MB olur; JSON gövdəsi üçün kiçik ehtiyatla 30mb — amma yalnız fayl
  // qəbul edən prosedurlarda. Qalanları 4mb (300 suallıq imtahan ~3mb): qeydiyyat kimi açıq
  // endpoint'lərə nəhəng gövdə göndərib yaddaşı/bazanı doldurmaq olmasın.
  const largeJson = express.json({ limit: "30mb" });
  const smallJson = express.json({ limit: "4mb" });
  app.use("/api/trpc", (req, res, next) =>
    procedureNames(req.path).some(n => LARGE_BODY_PROCEDURES.has(n))
      ? largeJson(req, res, next)
      : smallJson(req, res, next)
  );
  app.use(smallJson);
  app.use(express.urlencoded({ limit: "1mb", extended: true }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  app.get("/robots.txt", (_req, res) => {
    res.type("text/plain").send("User-agent: *\nDisallow: /\n");
  });

  app.get("/api/ready", async (_req, res) => {
    try {
      const db = await getDb();
      if (!db) throw new Error("no db");
      await db.execute(sql`select 1`);
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  app.use("/api/trpc", rejectBatchedAuth);
  app.use("/api/trpc", loginIpLimiter);
  app.use("/api/trpc", loginLimiter);
  app.use("/api/trpc", registrationLimiter);
  app.use("/api/trpc", registrationIpLimiter);
  app.use("/api/trpc", examStartIpLimiter);
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
      onError({ error, path }) {
        if (error.code === "INTERNAL_SERVER_ERROR")
          console.error(`[tRPC] ${path ?? "?"}:`, error);
      },
    })
  );

  if (process.env.NODE_ENV !== "production") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  await seedAdmin();

  const port = parseInt(process.env.PORT || "3000", 10);
  server.listen(port, "0.0.0.0", () => {
    console.log(`Server running on port ${port}`);
  });
}

startServer().catch(console.error);
