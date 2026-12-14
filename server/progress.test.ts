import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./db", async importOriginal => {
  const mod = await importOriginal<typeof import("./db")>();
  return {
    ...mod,
    getUserSpecialtyIds: vi.fn(),
    studentProgress: vi.fn(async () => ({
      work: [],
      missed: [],
      attendance: [],
    })),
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
const specialties = (map: Record<number, number[]>) =>
  vi
    .mocked(db.getUserSpecialtyIds)
    .mockImplementation(async id => map[id] ?? []);

beforeEach(() => {
  vi.clearAllMocks();
  specialties({ [STUDENT]: [7, 8], [MENTOR]: [7] });
});

describe("tələbə irəliləyişi — kim görür", () => {
  it("tələbə yalnız özünü görür", async () => {
    await call(STUDENT, "student").students.progress();
    expect(db.studentProgress).toHaveBeenCalledWith(STUDENT, [7, 8], undefined);
    await expect(
      call(STUDENT, "student").students.progress({ studentId: 99 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("mentor yalnız öz ixtisasındakı qeydləri görür", async () => {
    await call(MENTOR, "mentor").students.progress({ studentId: STUDENT });
    expect(db.studentProgress).toHaveBeenCalledWith(STUDENT, [7, 8], [7]);
  });

  it("ortaq ixtisası olmayan mentor görə bilmir", async () => {
    specialties({ [STUDENT]: [8], [MENTOR]: [7] });
    await expect(
      call(MENTOR, "mentor").students.progress({ studentId: STUDENT })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.studentProgress).not.toHaveBeenCalled();
  });

  it("admin hamısını görür, amma tələbə seçməlidir", async () => {
    await call(ADMIN, "admin").students.progress({ studentId: STUDENT });
    expect(db.studentProgress).toHaveBeenCalledWith(STUDENT, [7, 8], undefined);
    await expect(
      call(ADMIN, "admin").students.progress()
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
