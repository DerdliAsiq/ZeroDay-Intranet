import express from "express";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { procedureNames, requestIdentifier } from "./_core/rateLimit";

// Her testte limiter state'i sıfır olsun diye modülü taze import et.
async function startApp(status = 401) {
  const { vi } = await import("vitest");
  vi.resetModules();
  const rl = await import("./_core/rateLimit");
  const app = express();
  app.use(express.json());
  app.use(
    "/api/trpc",
    rl.rejectBatchedAuth,
    rl.loginIpLimiter,
    rl.loginLimiter
  );
  app.use("/api/trpc", (_req, res) => res.status(status).json({}));
  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${port}/api/trpc` };
}

let close: (() => void) | undefined;
afterEach(() => close?.());

const post = (url: string, body: unknown) =>
  fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

describe("auth rate limit", () => {
  it("parses procedure names and identifiers from batch and single bodies", () => {
    expect(procedureNames("/auth.me,auth.login")).toEqual([
      "auth.me",
      "auth.login",
    ]);
    expect(procedureNames("/auth.l%6Fgin%2Cauth.login")).toEqual([
      "auth.login",
      "auth.login",
    ]);
    expect(requestIdentifier({ "0": { json: { identifier: " Ali " } } })).toBe(
      "ali"
    );
    expect(requestIdentifier({ json: { identifier: "Veli" } })).toBe("veli");
    expect(requestIdentifier({ email: "a@b.c" })).toBe("a@b.c");
  });

  it("rejects login packed into a multi-procedure batch", async () => {
    const app = await startApp();
    close = () => app.server.close();
    const res = await post(
      `${app.url}/auth.login,auth.login,auth.login?batch=1`,
      {}
    );
    expect(res.status).toBe(400);
    const encoded = await post(
      `${app.url}/auth.login%2Cauth.login?batch=1`,
      {}
    );
    expect(encoded.status).toBe(400);
    const ok = await post(`${app.url}/auth.me,tasks.list?batch=1`, {});
    expect(ok.status).toBe(401);
  });

  it("rejects exams.start packed into a multi-procedure batch", async () => {
    const app = await startApp();
    close = () => app.server.close();
    expect(
      (await post(`${app.url}/exams.start,exams.start?batch=1`, {})).status
    ).toBe(400);
    expect(
      (await post(`${app.url}/exams.list,exams.start?batch=1`, {})).status
    ).toBe(400);
    expect((await post(`${app.url}/exams.start`, {})).status).toBe(401);
  });

  it("limits per identifier after 10 attempts", async () => {
    const app = await startApp();
    close = () => app.server.close();
    for (let i = 0; i < 10; i++) {
      expect(
        (
          await post(`${app.url}/auth.login`, {
            json: { identifier: "ali", password: "x" },
          })
        ).status
      ).toBe(401);
    }
    expect(
      (
        await post(`${app.url}/auth.login`, {
          json: { identifier: "ali", password: "x" },
        })
      ).status
    ).toBe(429);
    // Encode edilmiş path aynı limitlere takılır.
    expect(
      (
        await post(`${app.url}/auth.l%6Fgin`, {
          json: { identifier: "ali", password: "x" },
        })
      ).status
    ).toBe(429);
  });

  it("limits per IP even when identifier changes every attempt", async () => {
    const app = await startApp();
    close = () => app.server.close();
    for (let i = 0; i < 30; i++) {
      expect(
        (
          await post(`${app.url}/auth.login`, {
            json: { identifier: `u${i}`, password: "x" },
          })
        ).status
      ).toBe(401);
    }
    expect(
      (
        await post(`${app.url}/auth.login`, {
          json: { identifier: "u999", password: "x" },
        })
      ).status
    ).toBe(429);
  });

  it("does not count successful logins against the shared IP limit", async () => {
    const app = await startApp(200);
    close = () => app.server.close();
    for (let i = 0; i < 40; i++) {
      const res = await post(`${app.url}/auth.login`, {
        json: { identifier: `u${i}`, password: "x" },
      });
      expect(res.status).toBe(200);
    }
  });
});
