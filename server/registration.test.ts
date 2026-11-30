import { beforeEach, describe, expect, it, vi } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import { COOKIE_NAME } from "../shared/const";

vi.mock("./_core/auth", async (importOriginal) => {
  const mod = await importOriginal<typeof import("./_core/auth")>();
  return {
    ...mod,
    hashPassword: vi.fn(async (pw: string) => `hash:${pw}`),
    verifyPassword: vi.fn(async (pw: string, hash: string) => hash === `hash:${pw}`),
    signSession: vi.fn(async () => "test-token"),
  };
});

vi.mock("./db", async (importOriginal) => {
  const mod = await importOriginal<typeof import("./db")>();
  return {
    ...mod,
    getUserById: vi.fn(),
    getUserByUsername: vi.fn(),
    getUserByEmail: vi.fn(),
    getUserByIdentifier: vi.fn(),
    createUser: vi.fn(),
    createUserWithSpecialties: vi.fn(),
    listSpecialties: vi.fn(async () => []),
    listPendingUsers: vi.fn(),
    setUserStatus: vi.fn(),
  };
});

import {
  createUser,
  createUserWithSpecialties,
  listSpecialties,
  getUserByEmail,
  getUserByIdentifier,
  getUserById,
  getUserByUsername,
  listPendingUsers,
  setUserStatus,
} from "./db";

function context(role: "admin" | "mentor" | "student" | null = null): { ctx: TrpcContext; cookies: { name: string; token: string }[] } {
  const cookies: { name: string; token: string }[] = [];
  const ctx: TrpcContext = {
    user: role
      ? {
          id: 1,
          openId: null,
          name: "Admin",
          email: "admin@zeroday.local",
          username: "admin",
          passwordHash: "hash:admin123@",
          sessionVersion: 0,
          status: "approved",
          loginMethod: "password",
          role,
          createdAt: new Date(),
          updatedAt: new Date(),
          lastSignedIn: new Date(),
        }
      : null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {
      cookie: (name: string, token: string) => cookies.push({ name, token }),
    } as unknown as TrpcContext["res"],
  };
  return { ctx, cookies };
}

const userRow = (overrides: Record<string, unknown> = {}) => ({
  id: 2,
  openId: null,
  name: "Test Student",
  email: "student@example.com",
  username: "ogrenci1",
  passwordHash: "hash:Sifre123@@",
  sessionVersion: 0,
  status: "approved",
  loginMethod: "password",
  role: "student",
  createdAt: new Date(),
  updatedAt: new Date(),
  lastSignedIn: new Date(),
  ...overrides,
});

describe("self registration + admin approval", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listSpecialties).mockResolvedValue([]);
  });

  it("pending hesap oluşturur, username'i normalize eder", async () => {
    vi.mocked(getUserByUsername).mockResolvedValue(undefined);
    vi.mocked(getUserByEmail).mockResolvedValue(undefined);
    vi.mocked(createUserWithSpecialties).mockResolvedValue({ user: userRow({ status: "pending" }) } as never);

    const result = await appRouter.createCaller(context().ctx).auth.register({
      name: "Test Student",
      username: "  Ogrenci1  ",
      password: "Sifre123@@",
      email: "Student@Example.com",
    });

    expect(result).toEqual({ success: true });
    expect(createUserWithSpecialties).toHaveBeenCalledWith(expect.objectContaining({ username: "ogrenci1", email: "student@example.com", role: "student", status: "pending" }), []);
  });

  it("email olmadan da kayıt alır", async () => {
    vi.mocked(getUserByUsername).mockResolvedValue(undefined);
    vi.mocked(createUserWithSpecialties).mockResolvedValue({ user: userRow() } as never);
    await expect(
      appRouter.createCaller(context().ctx).auth.register({ name: "Test", username: "user_1", password: "Sifre123@@" })
    ).resolves.toEqual({ success: true });
    expect(createUserWithSpecialties).toHaveBeenCalledWith(expect.objectContaining({ email: null }), []);
  });

  it("doppelgänger username ve zayıf şifreyi reddeder", async () => {
    await expect(
      appRouter.createCaller(context().ctx).auth.register({ name: "Test", username: "user_1", password: "abcdefghij" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await expect(
      appRouter.createCaller(context().ctx).auth.register({ name: "Test", username: "ab", password: "Sifre123@@" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    vi.mocked(getUserByUsername).mockResolvedValue(userRow() as never);
    await expect(
      appRouter.createCaller(context().ctx).auth.register({ name: "Test", username: "ogrenci1", password: "Sifre123@@" })
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("qeydiyyatda seçilən ixtisaslar (təkrarsız) birlikdə yazılır", async () => {
    vi.mocked(getUserByUsername).mockResolvedValue(undefined);
    vi.mocked(listSpecialties).mockResolvedValue([{ id: 1, name: "A" }, { id: 2, name: "B" }] as never);
    vi.mocked(createUserWithSpecialties).mockResolvedValue({ user: userRow({ status: "pending" }) } as never);
    await expect(
      appRouter.createCaller(context().ctx).auth.register({ name: "Test", username: "user_2", password: "Sifre123@@", specialtyIds: [2, 1, 2] })
    ).resolves.toEqual({ success: true });
    expect(createUserWithSpecialties).toHaveBeenCalledWith(expect.objectContaining({ status: "pending" }), [2, 1]);
  });

  it("ixtisas varsa seçimsiz qeydiyyat rədd olunur", async () => {
    vi.mocked(getUserByUsername).mockResolvedValue(undefined);
    vi.mocked(listSpecialties).mockResolvedValue([{ id: 1, name: "A" }] as never);
    await expect(
      appRouter.createCaller(context().ctx).auth.register({ name: "Test", username: "user_3", password: "Sifre123@@" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(createUserWithSpecialties).not.toHaveBeenCalled();
  });

  it("mövcud olmayan ixtisas BAD_REQUEST qaytarır", async () => {
    vi.mocked(getUserByUsername).mockResolvedValue(undefined);
    vi.mocked(listSpecialties).mockResolvedValue([{ id: 1, name: "A" }] as never);
    vi.mocked(createUserWithSpecialties).mockResolvedValue("not_found");
    await expect(
      appRouter.createCaller(context().ctx).auth.register({ name: "Test", username: "user_4", password: "Sifre123@@", specialtyIds: [99] })
    ).rejects.toMatchObject({ code: "BAD_REQUEST", message: "Seçilən ixtisas tapılmadı" });
  });

  it("ixtisas siyahısı girişsiz görünür (yalnız id və ad)", async () => {
    vi.mocked(listSpecialties).mockResolvedValue([{ id: 1, name: "A", createdAt: new Date() }] as never);
    await expect(appRouter.createCaller(context().ctx).specialties.publicList()).resolves.toEqual([{ id: 1, name: "A" }]);
  });

  it("pending/rejected hesap giriş yapamaz, onaylı hesap username ve email ile girer", async () => {
    const { ctx, cookies } = context();

    vi.mocked(getUserByIdentifier).mockResolvedValue(userRow({ status: "pending" }) as never);
    await expect(appRouter.createCaller(ctx).auth.login({ identifier: "ogrenci1", password: "Sifre123@@" })).rejects.toMatchObject({ code: "FORBIDDEN" });

    vi.mocked(getUserByIdentifier).mockResolvedValue(userRow({ status: "rejected" }) as never);
    await expect(appRouter.createCaller(ctx).auth.login({ identifier: "ogrenci1", password: "Sifre123@@" })).rejects.toMatchObject({ code: "FORBIDDEN" });

    vi.mocked(getUserByIdentifier).mockResolvedValue(userRow() as never);
    await appRouter.createCaller(ctx).auth.login({ identifier: "ogrenci1", password: "Sifre123@@" });
    await appRouter.createCaller(ctx).auth.login({ email: "student@example.com", password: "Sifre123@@" });
    expect(cookies).toHaveLength(2);
    expect(cookies[0]?.name).toBe(COOKIE_NAME);
  });

  it("onay prosedürleri sadece admin tarafından çağrılabilir", async () => {
    vi.mocked(setUserStatus).mockResolvedValue({} as never);
    vi.mocked(getUserById).mockResolvedValue(userRow() as never);
    await expect(appRouter.createCaller(context("mentor").ctx).admin.approve({ id: 2 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(appRouter.createCaller(context("student").ctx).admin.reject({ id: 2 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(appRouter.createCaller(context("admin").ctx).admin.approve({ id: 2 })).resolves.toEqual({ success: true });
    expect(setUserStatus).toHaveBeenCalledWith(2, "approved");
    await expect(appRouter.createCaller(context("admin").ctx).admin.reject({ id: 2 })).resolves.toEqual({ success: true });
    expect(setUserStatus).toHaveBeenCalledWith(2, "rejected");
  });

  it("bekleyen kullanıcıları listeler", async () => {
    const rows = [userRow({ status: "pending" })];
    vi.mocked(listPendingUsers).mockResolvedValue(rows as never);
    const result = await appRouter.createCaller(context("admin").ctx).admin.pending();
    expect(result).toHaveLength(1);
    expect(result[0]).not.toHaveProperty("passwordHash");
    expect(result[0]).toMatchObject({ username: "ogrenci1", status: "pending" });
  });
});
