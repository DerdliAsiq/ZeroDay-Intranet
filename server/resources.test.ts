import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./db", async importOriginal => {
  const mod = await importOriginal<typeof import("./db")>();
  return {
    ...mod,
    getUserSpecialtyIds: vi.fn(),
    listResources: vi.fn(async () => []),
    getResourceById: vi.fn(),
    createResource: vi.fn(),
    countPendingResources: vi.fn(),
    approveResource: vi.fn(),
    deleteResource: vi.fn(),
  };
});

import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import * as db from "./db";

type Role = "admin" | "mentor" | "student";
const ADMIN = 1,
  STUDENT = 2,
  MENTOR = 3;
const call = (id: number, role: Role) =>
  appRouter.createCaller({
    user: { id, role, status: "approved" } as NonNullable<TrpcContext["user"]>,
    req: { headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  });
const link = { title: "OWASP Top 10", url: "https://owasp.org/Top10/" };
const resource = (extra: Record<string, unknown> = {}) =>
  ({
    id: 4,
    specialtyId: 7,
    createdBy: STUDENT,
    approved: false,
    ...extra,
  }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.getUserSpecialtyIds).mockResolvedValue([7]);
  vi.mocked(db.getResourceById).mockResolvedValue(resource());
  vi.mocked(db.countPendingResources).mockResolvedValue(0);
});

describe("kaynaklar — əlavə etmək", () => {
  it("tələbənin təklifi təsdiq gözləyir və öz ixtisasına bağlanır", async () => {
    await call(STUDENT, "student").resources.create({
      ...link,
      specialtyId: 99,
    });
    expect(db.createResource).toHaveBeenCalledWith(
      expect.objectContaining({
        approved: false,
        specialtyId: 7,
        createdBy: STUDENT,
      })
    );
  });

  it("mentorun əlavə etdiyi dərhal görünür", async () => {
    await call(MENTOR, "mentor").resources.create(link);
    expect(db.createResource).toHaveBeenCalledWith(
      expect.objectContaining({ approved: true, specialtyId: 7 })
    );
  });

  it("tələbənin 5 gözləyən təklifi varsa yenisi qəbul olunmur", async () => {
    vi.mocked(db.countPendingResources).mockResolvedValue(5);
    await expect(
      call(STUDENT, "student").resources.create(link)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.createResource).not.toHaveBeenCalled();
  });

  it.each(["javascript:alert(1)", "data:text/html,x", "owasp.org"])(
    "http olmayan link rədd edilir: %s",
    async url => {
      await expect(
        call(MENTOR, "mentor").resources.create({ ...link, url })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(db.createResource).not.toHaveBeenCalled();
    }
  );
});

describe("kaynaklar — görmək, təsdiq, silmək", () => {
  it("tələbəyə öz gözləyən təklifləri də verilir, mentora ixtisası üzrə hamısı", async () => {
    await call(STUDENT, "student").resources.list();
    expect(db.listResources).toHaveBeenLastCalledWith([7], STUDENT);
    await call(MENTOR, "mentor").resources.list();
    expect(db.listResources).toHaveBeenLastCalledWith([7], undefined);
    await call(ADMIN, "admin").resources.list();
    expect(db.listResources).toHaveBeenLastCalledWith(undefined, undefined);
  });

  it("başqa ixtisasın mentoru təsdiq edə bilmir", async () => {
    vi.mocked(db.getUserSpecialtyIds).mockResolvedValue([8]);
    await expect(
      call(MENTOR, "mentor").resources.approve({ id: 4 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.approveResource).not.toHaveBeenCalled();
  });

  it("tələbə təsdiq edə bilmir", async () => {
    await expect(
      call(STUDENT, "student").resources.approve({ id: 4 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("tələbə yalnız öz gözləyən təklifini silir", async () => {
    await call(STUDENT, "student").resources.remove({ id: 4 });
    expect(db.deleteResource).toHaveBeenCalledWith(4);
    for (const extra of [{ createdBy: 99 }, { approved: true }]) {
      vi.mocked(db.getResourceById).mockResolvedValue(resource(extra));
      await expect(
        call(STUDENT, "student").resources.remove({ id: 4 })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(db.deleteResource).toHaveBeenCalledTimes(1);
  });
});
