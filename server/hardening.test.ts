import express from "express";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { jwtSecretProblem } from "./_core/password";
import { withTls } from "./pgUrl";

describe("açılış və bağlantı qorumaları", () => {
  it("boş, nümunə və qısa JWT_SECRET rədd edilir", () => {
    expect(jwtSecretProblem("")).toBeTruthy();
    expect(jwtSecretProblem("uzun-rastgele-bir-secret")).toBeTruthy();
    expect(jwtSecretProblem("a".repeat(31))).toBeTruthy();
    expect(jwtSecretProblem("a".repeat(32))).toBeNull();
  });

  it("uzaq bazaya TLS əlavə olunur; lokal və sslmode verilmiş URL dəyişmir", () => {
    expect(withTls("postgresql://u:p@db.example.com:5432/x")).toContain(
      "sslmode=no-verify"
    );
    expect(withTls("postgresql://u:p@db.example.com/x?a=1")).toContain(
      "a=1&sslmode=no-verify"
    );
    for (const url of [
      "postgresql://u:p@localhost/x",
      "postgresql://u:p@127.0.0.1/x",
      "postgresql://u:p@db.example.com/x?sslmode=require",
      "yanlış url",
    ]) {
      expect(withTls(url)).toBe(url);
    }
  });
});

describe("böyük gövdə yalnız etibarlı tokenlə oxunur", () => {
  let close: (() => void) | undefined;
  afterEach(() => close?.());

  async function start() {
    vi.stubEnv("JWT_SECRET", "s".repeat(40));
    vi.resetModules();
    const { jsonBody } = await import("./_core/bodyParser");
    const { signSession } = await import("./_core/auth");
    const app = express();
    app.use("/api/trpc", jsonBody, (req, res) =>
      res.json({ size: JSON.stringify(req.body).length })
    );
    const server = app.listen(0);
    close = () => server.close();
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/trpc`;
    return { url, token: await signSession(1, 0) };
  }
  const post = (url: string, bytes: number, token?: string) =>
    fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ json: "a".repeat(bytes) }),
    });

  it("girişsiz 5MB fayl sorğusu oxunmadan 401 alır; tokenlə keçir; adi prosedurda limit 4MB", async () => {
    const { url, token } = await start();
    const denied = await post(`${url}/submissions.create`, 5_000_000);
    expect(denied.status).toBe(401);
    // tRPC formatında: client mesajı oxuya bilsin.
    expect((await denied.json()).error.json.data.code).toBe("UNAUTHORIZED");
    expect(
      (await post(`${url}/submissions.create`, 5_000_000, "saxta.token.deyil"))
        .status
    ).toBe(401);
    expect(
      (await post(`${url}/submissions.create`, 5_000_000, token)).status
    ).toBe(200);
    expect((await post(`${url}/auth.register`, 5_000_000, token)).status).toBe(
      413
    );
    expect((await post(`${url}/auth.register`, 100)).status).toBe(200);
  });
});
