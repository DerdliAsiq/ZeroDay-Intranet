import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.JWT_SECRET = "test-secret-for-security-fixes-only";
});

import { appRouter } from "./routers";
import { authenticateRequest, hashPassword, signSession } from "./_core/auth";
import type { TrpcContext } from "./_core/context";
import { COOKIE_NAME } from "../shared/const";

vi.mock("./db", async (importOriginal) => {
  const mod = await importOriginal<typeof import("./db")>();
  return {
    ...mod,
    getUserById: vi.fn(),
    getUserByUsername: vi.fn(),
    getUserByEmail: vi.fn(),
    createUser: vi.fn(),
    createUserWithSpecialties: vi.fn(),
    listSpecialties: vi.fn(async () => []),
    updateUserPassword: vi.fn(),
    setUserStatus: vi.fn(),
  };
});

import { createUser, createUserWithSpecialties, getUserById, setUserStatus, updateUserPassword } from "./db";

const baseUser = {
  id: 2,
  openId: null,
  name: "Test Student",
  email: null,
  username: "ogrenci1",
  passwordHash: "",
  sessionVersion: 0,
  status: "approved",
  loginMethod: "password",
  role: "student",
  createdAt: new Date(),
  updatedAt: new Date(),
  lastSignedIn: new Date(),
};

function context(role: "admin" | "student" = "student"): TrpcContext {
  return {
    user: { ...baseUser, id: role === "admin" ? 1 : 2, role, name: role === "admin" ? "Admin" : "Test Student" } as TrpcContext["user"],
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { cookie: vi.fn(), clearCookie: vi.fn() } as unknown as TrpcContext["res"],
  };
}

describe("güvenlik düzeltmeleri", () => {
  beforeEach(() => vi.clearAllMocks());

  it("email'siz kullanıcı şifresini değiştirebilir (id ile arama)", async () => {
    const hash = await hashPassword("Sifre123@@");
    vi.mocked(getUserById).mockResolvedValue({ ...baseUser, passwordHash: hash } as never);
    vi.mocked(updateUserPassword).mockResolvedValue({} as never);

    await expect(
      appRouter.createCaller(context("student")).auth.changePassword({ current: "Sifre123@@", next: "YeniSifre456#" })
    ).resolves.toEqual({ success: true });
    expect(updateUserPassword).toHaveBeenCalledWith(2, expect.any(String));
  });

  it("onay/red var olmayan kullanıcı için NOT_FOUND döner", async () => {
    vi.mocked(getUserById).mockResolvedValue(undefined);
    await expect(appRouter.createCaller(context("admin")).admin.approve({ id: 999 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(appRouter.createCaller(context("admin")).admin.reject({ id: 999 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(setUserStatus).not.toHaveBeenCalled();
  });

  it("DB unique hatası register'da CONFLICT'e çevrilir", async () => {
    vi.mocked(getUserById).mockResolvedValue(undefined);
    vi.mocked(createUserWithSpecialties).mockRejectedValue({ code: "23505" });
    await expect(
      appRouter.createCaller(context()).auth.register({ name: "Test", username: "ogrenci1", password: "Sifre123@@" })
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("email ve username boş gönderilse de kullanıcı oluşturulur", async () => {
    vi.mocked(createUser).mockResolvedValue(baseUser as never);
    await expect(
      appRouter.createCaller(context("admin")).admin.createUser({
        email: "   ", username: "", name: "Yeni Mentor", password: "Sifre123@@", role: "mentor",
      })
    ).resolves.toMatchObject({ id: 2 });
    expect(createUser).toHaveBeenCalledWith(expect.objectContaining({ email: null, username: null }));
  });

  it("boş email ile self-registration çalışır", async () => {
    vi.mocked(createUserWithSpecialties).mockResolvedValue({ user: baseUser } as never);
    await expect(
      appRouter.createCaller(context()).auth.register({ name: "Test", username: "ogrenci2", password: "Sifre123@@", email: "" })
    ).resolves.toEqual({ success: true });
    expect(createUserWithSpecialties).toHaveBeenCalledWith(expect.objectContaining({ email: null }), []);
  });

  it("Zod doğrulama hataları anlaşılır mesaja çevrilir", async () => {
    const { z } = await import("zod");
    const { friendlyInputMessage } = await import("./_core/trpc");
    const parsed = z.object({ email: z.string().email() }).safeParse({ email: "gecersiz-email" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(friendlyInputMessage(parsed.error)).toBe("Düzgün email ünvanı daxil edin");
    }
  });

  it("reddedilen kullanıcının geçerli JWT'si artık doğrulanmaz", async () => {
    const token = await signSession(2, 0);
    const req = { headers: { cookie: `${COOKIE_NAME}=${token}` } } as never;

    vi.mocked(getUserById).mockResolvedValue({ ...baseUser, status: "rejected" } as never);
    expect(await authenticateRequest(req)).toBeNull();

    vi.mocked(getUserById).mockResolvedValue({ ...baseUser, status: "approved" } as never);
    expect(await authenticateRequest(req)).toMatchObject({ id: 2 });
  });
});
