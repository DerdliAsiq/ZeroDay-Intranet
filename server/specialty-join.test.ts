import { beforeEach, describe, expect, it, vi } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

vi.mock("./db", async (importOriginal) => {
  const mod = await importOriginal<typeof import("./db")>();
  return {
    ...mod,
    addUserSpecialty: vi.fn(),
    listSpecialties: vi.fn(),
    getUserSpecialtyIds: vi.fn(),
    setUserSpecialties: vi.fn(),
  };
});

import { addUserSpecialty, getUserSpecialtyIds, listSpecialties, setUserSpecialties } from "./db";

function context(role: "admin" | "mentor" | "student", id = 5): TrpcContext {
  return {
    user: {
      id,
      openId: null,
      name: "Test",
      email: null,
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
  } as TrpcContext;
}

describe("tələbənin ixtisas seçməsi", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listSpecialties).mockResolvedValue([
      { id: 1, name: "Frontend", createdAt: new Date() },
      { id: 2, name: "Backend", createdAt: new Date() },
    ] as never);
    vi.mocked(getUserSpecialtyIds).mockResolvedValue([1]);
  });

  it("tələbə ixtisasa qoşula bilir", async () => {
    vi.mocked(addUserSpecialty).mockResolvedValue("added");
    await expect(appRouter.createCaller(context("student")).specialties.join({ specialtyId: 2 }))
      .resolves.toEqual({ success: true, alreadyJoined: false });
    expect(addUserSpecialty).toHaveBeenCalledWith(5, 2, expect.any(Number));
  });

  it("təkrar qoşulma xəta vermir", async () => {
    vi.mocked(addUserSpecialty).mockResolvedValue("exists");
    await expect(appRouter.createCaller(context("student")).specialties.join({ specialtyId: 1 }))
      .resolves.toEqual({ success: true, alreadyJoined: true });
  });

  it("limit keçiləndə BAD_REQUEST", async () => {
    vi.mocked(addUserSpecialty).mockResolvedValue("limit");
    await expect(appRouter.createCaller(context("student")).specialties.join({ specialtyId: 2 }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("mövcud olmayan ixtisas NOT_FOUND", async () => {
    vi.mocked(addUserSpecialty).mockResolvedValue("not_found");
    await expect(appRouter.createCaller(context("student")).specialties.join({ specialtyId: 99 }))
      .rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("mentor və admin özü qoşula bilməz", async () => {
    for (const role of ["mentor", "admin"] as const) {
      await expect(appRouter.createCaller(context(role)).specialties.join({ specialtyId: 2 }))
        .rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(addUserSpecialty).not.toHaveBeenCalled();
  });

  it("tələbə ixtisas siyahısını dəyişə (çıxa) bilməz", async () => {
    await expect(
      appRouter.createCaller(context("student")).specialties.setForUser({ userId: 5, specialtyIds: [] })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(setUserSpecialties).not.toHaveBeenCalled();
  });

  it("available yalnız id və ad qaytarır", async () => {
    const res = await appRouter.createCaller(context("student")).specialties.available();
    expect(res.specialties).toEqual([{ id: 1, name: "Frontend" }, { id: 2, name: "Backend" }]);
    expect(res.mine).toEqual([1]);
    expect(res.canJoin).toBe(true);
  });
});
