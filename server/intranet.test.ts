import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

function context(role: "admin" | "mentor" | "student"): TrpcContext {
  return {
    user: {
      id: 7,
      openId: null,
      name: "Test",
      email: "test@example.com",
      passwordHash: null,
      sessionVersion: 0,
      loginMethod: "email",
      role,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

describe("Zero Day intranet access", () => {
  it("returns dashboard data for an authenticated student", async () => {
    const result = await appRouter.createCaller(context("student")).dashboard();
    expect(result).toHaveProperty("stats");
    expect(result).toHaveProperty("tasks");
    expect(result).toHaveProperty("lessons");
  });

  it("blocks task creation for students", async () => {
    await expect(
      appRouter.createCaller(context("student")).tasks.create({ title: "Test task", description: "Test description" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("blocks role change for mentors", async () => {
    await expect(
      appRouter.createCaller(context("mentor")).admin.setRole({ id: 2, role: "mentor" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("blocks self role change for admins", async () => {
    await expect(
      appRouter.createCaller(context("admin")).admin.setRole({ id: 7, role: "student" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("rejects weak passwords on user creation", async () => {
    await expect(
      appRouter.createCaller(context("admin")).admin.createUser({ email: "w@example.com", name: "W", password: "abcdefghij", role: "student" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("blocks task archive for students", async () => {
    await expect(
      appRouter.createCaller(context("student")).tasks.setStatus({ id: 1, status: "archived" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("blocks lesson delete for students", async () => {
    await expect(
      appRouter.createCaller(context("student")).lessons.remove({ id: 1 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("blocks review for students", async () => {
    await expect(
      appRouter.createCaller(context("student")).submissions.review({ id: 1, grade: 8 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("blocks user management for mentors", async () => {
    await expect(
      appRouter.createCaller(context("mentor")).admin.deleteUser({ id: 2 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("rejects review for missing submission without DB", async () => {
    await expect(
      appRouter.createCaller(context("mentor")).submissions.review({ id: 1, grade: 8 })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("rejects out-of-range grades", async () => {
    await expect(
      appRouter.createCaller(context("admin")).submissions.review({ id: 1, grade: 11 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("rejects gradeless review", async () => {
    await expect(
      appRouter.createCaller(context("admin")).submissions.review({ id: 1 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("rejects review for missing submission", async () => {
    await expect(
      appRouter.createCaller(context("mentor")).submissions.review({ id: 999, grade: 8 })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("rejects task creation with past due date", async () => {
    await expect(
      appRouter.createCaller(context("mentor")).tasks.create({
        title: "Keçmiş task",
        description: "Keçmiş açıqlama",
        dueAt: new Date(Date.now() - 86400000).toISOString(),
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("rejects lesson with end before start", async () => {
    const now = Date.now();
    await expect(
      appRouter.createCaller(context("mentor")).lessons.create({
        title: "Dərs",
        instructor: "Müəllim",
        track: "Track",
        startsAt: new Date(now + 3600000).toISOString(),
        endsAt: new Date(now).toISOString(),
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("rejects lesson with empty title", async () => {
    const now = Date.now();
    await expect(
      appRouter.createCaller(context("mentor")).lessons.create({
        title: "",
        instructor: "Müəllim",
        track: "Track",
        startsAt: new Date(now).toISOString(),
        endsAt: new Date(now + 3600000).toISOString(),
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("rejects file uploads over the 20MB limit", async () => {
    // base64: 4 simvol = 3 bayt → 28M simvol ≈ 21MB.
    const big = "a".repeat(28_000_000);
    await expect(
      appRouter.createCaller(context("student")).submissions.create({ taskId: 1, fileName: "big.bin", fileData: big })
    ).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE", message: "Fayl 20MB-dan böyük ola bilməz" });
  });

  it("does not size-reject files just under the limit", async () => {
    const ok = "a".repeat(25_000_000); // ≈ 18.75MB
    const result = await appRouter.createCaller(context("student"))
      .submissions.create({ taskId: 1, fileName: "ok.pdf", fileData: ok })
      .catch((e: { code?: string }) => e);
    expect((result as { code?: string })?.code).not.toBe("PAYLOAD_TOO_LARGE");
  });
});
