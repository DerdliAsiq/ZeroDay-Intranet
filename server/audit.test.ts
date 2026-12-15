import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./db", async importOriginal => {
  const mod = await importOriginal<typeof import("./db")>();
  return {
    ...mod,
    createAuditEntry: vi.fn(),
    listAuditLog: vi.fn(async () => []),
    getUserById: vi.fn(),
    getUserByEmail: vi.fn(async () => undefined),
    createUser: vi.fn(async (v: unknown) => v),
    deleteUserCascade: vi.fn(),
    getResourceById: vi.fn(),
    getBadgeById: vi.fn(),
    getBadgeAwardById: vi.fn(),
    createBadgeAward: vi.fn(),
    setBadgeImage: vi.fn(),
    deleteBadgeAward: vi.fn(),
    deleteResource: vi.fn(),
    createResource: vi.fn(),
    countPendingResources: vi.fn(async () => 0),
    getUserSpecialtyIds: vi.fn(async () => [7]),
    listSpecialties: vi.fn(async () => []),
  };
});

import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import * as db from "./db";
import { pngDataUrl } from "./pngFixture";

type Role = "admin" | "mentor" | "student";
const call = (id: number, role: Role) =>
  appRouter.createCaller({
    user: {
      id,
      role,
      name: `${role}${id}`,
      status: "approved",
    } as NonNullable<TrpcContext["user"]>,
    req: { headers: {}, ip: "1.2.3.4" } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  });
const entries = () => vi.mocked(db.createAuditEntry).mock.calls.map(c => c[0]);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.getUserById).mockResolvedValue({
    id: 9,
    name: "Tural Həsənov",
  } as never);
  vi.mocked(db.getResourceById).mockResolvedValue({
    id: 4,
    title: "OWASP",
    specialtyId: 7,
    createdBy: 3,
  } as never);
});

describe("denetim jurnalı", () => {
  it("kim, nə, haradan — şifrə jurnala düşmür", async () => {
    await call(1, "admin").admin.createUser({
      name: "Yeni Üzv",
      username: "yeniuzv",
      password: "Gizli-Şifrə-123a",
      role: "mentor",
    });
    expect(entries()).toEqual([
      {
        actorId: 1,
        actorName: "admin1",
        action: "admin.createUser",
        target: null,
        detail: { name: "Yeni Üzv", role: "mentor" },
        ip: "1.2.3.4",
      },
    ]);
    expect(JSON.stringify(entries())).not.toContain("Gizli");
  });

  it("silinən istifadəçinin adı silinmədən əvvəl yazılır", async () => {
    vi.mocked(db.deleteUserCascade).mockImplementation(async () => {
      vi.mocked(db.getUserById).mockResolvedValue(undefined as never);
    });
    await call(1, "admin").admin.deleteUser({ id: 9 });
    expect(entries()[0]).toMatchObject({
      action: "admin.deleteUser",
      target: "Tural Həsənov",
      detail: { id: 9 },
    });
  });

  it("mentorun protected ucdakı əməliyyatı da yazılır", async () => {
    await call(3, "mentor").resources.remove({ id: 4 });
    expect(entries()[0]).toMatchObject({
      actorId: 3,
      action: "resources.remove",
      target: "OWASP",
    });
  });

  it("rozet vermək və geri almaq tələbə və rozet adı ilə yazılır", async () => {
    vi.mocked(db.getBadgeById).mockResolvedValue({
      id: 4,
      name: "Ayın tələbəsi",
      specialtyId: 7,
    } as never);
    vi.mocked(db.getUserById).mockResolvedValue({
      id: 9,
      name: "Tural Həsənov",
      role: "student",
    } as never);
    vi.mocked(db.getBadgeAwardById).mockResolvedValue({
      id: 11,
      badgeId: 4,
      studentId: 9,
    } as never);
    await call(3, "mentor").badges.award({ badgeId: 4, studentId: 9 });
    await call(3, "mentor").badges.revoke({ id: 11 });
    expect(entries()).toMatchObject([
      {
        action: "badges.award",
        target: "Tural Həsənov — Ayın tələbəsi",
        detail: { badgeId: 4, studentId: 9 },
      },
      { action: "badges.revoke", target: "Tural Həsənov — Ayın tələbəsi" },
    ]);
  });

  it("rozet şəklini dəyişmək adla yazılır, şəklin özü jurnala düşmür", async () => {
    vi.mocked(db.getBadgeById).mockResolvedValue({
      id: 4,
      name: "Klub loqosu",
      specialtyId: 7,
    } as never);
    await call(3, "mentor").badges.setImage({
      id: 4,
      image: pngDataUrl(),
    });
    expect(entries()[0]).toMatchObject({
      action: "badges.setImage",
      target: "Klub loqosu",
      detail: { id: 4 },
    });
    expect(JSON.stringify(entries())).not.toContain("iVBOR");
  });

  it("tələbə əməliyyatı, sorğu və rədd edilən əməliyyat yazılmır", async () => {
    await call(2, "student").resources.create({
      title: "Link",
      url: "https://example.org",
    });
    await call(1, "admin").resources.list();
    await expect(
      call(1, "admin").admin.deleteUser({ id: 1 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(entries()).toEqual([]);
  });

  it("jurnal yazılmasa da əməliyyat uğurlu olur", async () => {
    vi.mocked(db.createAuditEntry).mockRejectedValueOnce(new Error("db"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(
      call(3, "mentor").resources.remove({ id: 4 })
    ).resolves.toEqual({ success: true });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("sxemdən kənar böyük mətn və obyekt jurnala düşmür", async () => {
    // Girişi yoxlamadan əvvəl oxuyuruq: artıq açarlar prosedura keçir, amma jurnalı doldurmamalıdır.
    await call(3, "mentor").resources.remove({
      id: 4,
      title: "x".repeat(5000),
      role: { a: 1 },
      scores: ["y".repeat(5000)],
    } as never);
    expect(entries()[0].detail).toEqual({ id: 4 });
  });

  it("jurnalı yalnız admin oxuyur", async () => {
    await call(1, "admin").audit.list();
    expect(db.listAuditLog).toHaveBeenCalled();
    await expect(call(3, "mentor").audit.list()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
