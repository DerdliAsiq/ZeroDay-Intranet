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
import { examStartIpLimiter, loginIpLimiter, loginLimiter, registrationIpLimiter, registrationLimiter, rejectBatchedAuth } from "./rateLimit";
import { serveStatic, setupVite } from "./vite";
import { ensureAdmin, getDb } from "../db";

async function seedAdmin() {
  if (!ENV.adminEmail || !ENV.adminPassword) return;
  const problem = adminSeedPasswordProblem(ENV.adminPassword);
  if (problem) {
    console.error(`[Seed] admin skipped: ${problem}. Güçlü bir ADMIN_PASSWORD ayarlayın.`);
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
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });
  // 20MB fayl base64-də ~27MB olur; JSON gövdəsi üçün kiçik ehtiyatla 30mb. Daha böyük
  // gövdələr parse edilmədən 413 ilə rədd olunur (yaddaş qorunur).
  app.use(express.json({ limit: "30mb" }));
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
