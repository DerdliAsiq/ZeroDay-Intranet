import { beforeEach, describe, expect, it, vi } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

vi.mock("./db", async (importOriginal) => {
  const mod = await importOriginal<typeof import("./db")>();
  return {
    ...mod,
    getTaskById: vi.fn(),
    getUserSpecialtyIds: vi.fn(),
    listSubmissions: vi.fn(),
    createSubmission: vi.fn(),
    listUsers: vi.fn(),
  };
});

import { createSubmission, getTaskById, getUserSpecialtyIds, listSubmissions, listUsers } from "./db";

function context(role: "admin" | "student" = "student", id = 5): TrpcContext {
  return {
    user: {
      id,
      openId: null,
      name: "Test",
      email: "test@example.com",
      username: "testuser",
      passwordHash: null,
      sessionVersion: 0,
      status: "approved",
      loginMethod: "password",
      role,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

const activeTask = { id: 1, status: "active", specialtyId: null, dueAt: null, assigneeIds: null, allowedTypes: ["pdf", "exe", "zip"] } as never;

describe("veri bütünlüğü ve pagination", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getTaskById).mockResolvedValue(activeTask);
    vi.mocked(getUserSpecialtyIds).mockResolvedValue([1]);
    vi.mocked(listSubmissions).mockResolvedValue([]);
    vi.mocked(createSubmission).mockResolvedValue({} as never);
    vi.mocked(listUsers).mockResolvedValue([]);
  });

  it("çift uzantılı yasaklı dosyayı reddeder", async () => {
    await expect(
      appRouter.createCaller(context()).submissions.create({
        taskId: 1,
        fileName: "odev.exe.pdf",
        fileData: "data:application/pdf;base64,SGVsbG8=",
        fileType: "application/pdf",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("DB unique hatasını anlaşılır mesaja çevirir", async () => {
    vi.mocked(createSubmission).mockRejectedValue({ code: "23505" });
    await expect(
      appRouter.createCaller(context()).submissions.create({ taskId: 1, fileName: "odev.pdf" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST", message: "Artıq təhvil vermisiniz" });
  });

  it("uzun dərs sahəsi baza xətası əvəzinə giriş xətası verir", async () => {
    const lesson = {
      title: "a",
      instructor: "a",
      track: "a",
      startsAt: "2030-01-01T10:00:00Z",
      endsAt: "2030-01-01T11:00:00Z",
    };
    const admin = appRouter.createCaller(context("admin"));
    for (const bad of [
      { track: "a".repeat(121) },
      { instructor: "a".repeat(161) },
    ])
      await expect(
        admin.lessons.create({ ...lesson, ...bad })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("təhvil siyahısı 1000-dən çox yüklənə bilir", async () => {
    await appRouter.createCaller(context()).submissions.list({ limit: 1200 });
    expect(listSubmissions).toHaveBeenCalledWith(5, 1200, undefined);
  });

  it("limit/offset parametrleri DB katmanına iletilir", async () => {
    await appRouter.createCaller(context("admin")).admin.users({ limit: 500, offset: 100 });
    expect(listUsers).toHaveBeenCalledWith(500, 100);

    await appRouter.createCaller(context()).submissions.list({ limit: 300, offset: 50 });
    expect(listSubmissions).toHaveBeenCalledWith(5, 300, 50);
  });
});
