import { beforeEach, describe, expect, it, vi } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

vi.mock("./db", async importOriginal => {
  const mod = await importOriginal<typeof import("./db")>();
  return {
    ...mod,
    getUserSpecialtyIds: vi.fn(),
    getUserById: vi.fn(),
    setUserRole: vi.fn(),
    getTaskById: vi.fn(),
    getSubmissionById: vi.fn(),
    updateSubmission: vi.fn(),
    createTask: vi.fn(),
    listTasks: vi.fn(),
    listSubmissions: vi.fn(),
    listStudents: vi.fn(),
  };
});

import {
  createTask,
  getSubmissionById,
  getTaskById,
  getUserById,
  getUserSpecialtyIds,
  setUserRole,
  listStudents,
  listSubmissions,
  listTasks,
  updateSubmission,
} from "./db";

function context(
  role: "admin" | "mentor" | "student",
  id: number
): TrpcContext {
  return {
    user: {
      id,
      openId: null,
      name: "Test",
      email: "test@example.com",
      username: "user",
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

describe("ixtisas bazlı yetki ayrımı", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSubmissionById).mockResolvedValue({
      id: 10,
      taskId: 1,
      studentId: 5,
    } as never);
    vi.mocked(updateSubmission).mockResolvedValue({} as never);
    vi.mocked(createTask).mockResolvedValue({ id: 1 } as never);
    vi.mocked(listTasks).mockResolvedValue([]);
    vi.mocked(listSubmissions).mockResolvedValue([]);
    vi.mocked(listStudents).mockResolvedValue([]);
  });

  it("başqa ixtisaslı mentor qiymət yazamaz", async () => {
    vi.mocked(getTaskById).mockResolvedValue({
      id: 1,
      specialtyId: 1,
    } as never);
    vi.mocked(getUserSpecialtyIds).mockImplementation(async (id: number) =>
      id === 1 ? [1] : [2]
    );

    await expect(
      appRouter
        .createCaller(context("mentor", 1))
        .submissions.review({ id: 10, grade: 9 })
    ).resolves.toBeDefined();
    await expect(
      appRouter
        .createCaller(context("mentor", 2))
        .submissions.review({ id: 10, grade: 9 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(updateSubmission).toHaveBeenCalledTimes(1);
  });

  it("ümumi task'ı ixtisası olan hər mentor qiymətləndirə bilər", async () => {
    vi.mocked(getTaskById).mockResolvedValue({
      id: 1,
      specialtyId: null,
    } as never);
    vi.mocked(getUserSpecialtyIds).mockResolvedValue([2]);
    await expect(
      appRouter
        .createCaller(context("mentor", 2))
        .submissions.review({ id: 10, grade: 8 })
    ).resolves.toBeDefined();
  });

  it("ixtisassız mentor heçbir təhvili qiymətləndirə bilməz", async () => {
    vi.mocked(getTaskById).mockResolvedValue({
      id: 1,
      specialtyId: null,
    } as never);
    vi.mocked(getUserSpecialtyIds).mockResolvedValue([]);
    await expect(
      appRouter
        .createCaller(context("mentor", 9))
        .submissions.review({ id: 10, grade: 8 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("mentorun görünürlüyü öz ixtisası və ümumi tasklarla sınırlıdır", async () => {
    vi.mocked(getUserSpecialtyIds).mockResolvedValue([2]);
    await appRouter.createCaller(context("mentor", 2)).tasks.list();
    expect(listTasks).toHaveBeenCalledWith(
      expect.objectContaining({ staff: true, specialtyIds: [2] })
    );
    await appRouter.createCaller(context("mentor", 2)).submissions.list();
    expect(listSubmissions).toHaveBeenCalledWith(
      undefined,
      undefined,
      undefined,
      [2],
      2
    );
    await appRouter.createCaller(context("mentor", 2)).students.list();
    expect(listStudents).toHaveBeenCalledWith([2]);
  });

  it("çox ixtisaslı tələbə hər iki ixtisasın tasklarını görür", async () => {
    vi.mocked(getUserSpecialtyIds).mockResolvedValue([1, 2]);
    await appRouter.createCaller(context("student", 5)).tasks.list();
    expect(listTasks).toHaveBeenCalledWith(
      expect.objectContaining({ specialtyIds: [1, 2] })
    );
  });

  it("mentorun yaratdığı task onun ixtisasına bağlanır", async () => {
    vi.mocked(getUserSpecialtyIds).mockResolvedValue([1]);
    await appRouter.createCaller(context("mentor", 1)).tasks.create({
      title: "Test task",
      description: "Test description",
      specialtyId: 2,
    });
    expect(createTask).toHaveBeenCalledWith(
      expect.objectContaining({ specialtyId: 1 })
    );
  });

  it("admin bütün ixtisaslara görünürlük və ümumi task yetkisine sahibdir", async () => {
    await appRouter.createCaller(context("admin", 100)).tasks.list();
    expect(listTasks).toHaveBeenCalledWith(
      expect.objectContaining({ specialtyIds: undefined })
    );
    await appRouter.createCaller(context("admin", 100)).tasks.create({
      title: "Test task",
      description: "Test description",
      specialtyId: null,
    });
    expect(createTask).toHaveBeenCalledWith(
      expect.objectContaining({ specialtyId: null })
    );
  });
});

describe("rol dəyişəndə ixtisas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getUserById).mockResolvedValue({ id: 5 } as never);
  });
  const setRole = () =>
    appRouter
      .createCaller(context("admin", 1))
      .admin.setRole({ id: 5, role: "mentor" });

  it("bir neçə ixtisaslı istifadəçi mentor edilə bilməz", async () => {
    vi.mocked(getUserSpecialtyIds).mockResolvedValue([1, 2]);
    await expect(setRole()).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(setUserRole).not.toHaveBeenCalled();
  });

  it("bir ixtisaslı mentor edilə bilər", async () => {
    vi.mocked(getUserSpecialtyIds).mockResolvedValue([1]);
    await expect(setRole()).resolves.toEqual({ success: true });
    expect(setUserRole).toHaveBeenCalledWith(5, "mentor");
  });
});
