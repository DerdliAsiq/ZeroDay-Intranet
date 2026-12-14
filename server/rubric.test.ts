import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./db", async importOriginal => {
  const mod = await importOriginal<typeof import("./db")>();
  return {
    ...mod,
    getUserSpecialtyIds: vi.fn(async () => []),
    createTask: vi.fn(async (v: unknown) => v),
    getTaskById: vi.fn(),
    getSubmissionById: vi.fn(),
    updateSubmission: vi.fn(),
  };
});

import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import * as db from "./db";

const admin = appRouter.createCaller({
  user: { id: 1, role: "admin", status: "approved" } as NonNullable<
    TrpcContext["user"]
  >,
  req: { headers: {} } as TrpcContext["req"],
  res: {} as TrpcContext["res"],
});
const base = { title: "Hesabat", description: "Təsvir" };
const rubric = [
  { label: "Aydınlıq", max: 3 },
  { label: "Alətlər", max: 4 },
  { label: "Nəticə", max: 3 },
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.getSubmissionById).mockResolvedValue({
    id: 9,
    taskId: 50,
    studentId: 2,
  } as never);
  vi.mocked(db.getTaskById).mockResolvedValue({ id: 50, rubric } as never);
});

describe("rubrik — task yaradılması", () => {
  it("meyarların cəmi 10 deyilsə rədd edir", async () => {
    await expect(
      admin.tasks.create({ ...base, rubric: rubric.slice(0, 2) })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.createTask).not.toHaveBeenCalled();
  });

  it("meyarları saxlayır, boş siyahını null edir", async () => {
    await admin.tasks.create({ ...base, rubric });
    expect(db.createTask).toHaveBeenLastCalledWith(
      expect.objectContaining({ rubric })
    );
    await admin.tasks.create({ ...base, rubric: [] });
    expect(db.createTask).toHaveBeenLastCalledWith(
      expect.objectContaining({ rubric: null })
    );
  });
});

describe("rubrik — qiymətləndirmə", () => {
  it("qiymət balların cəmidir, brauzerin göndərdiyi qiymət nəzərə alınmır", async () => {
    await admin.submissions.review({ id: 9, grade: 10, scores: [2, 4, 1] });
    expect(db.updateSubmission).toHaveBeenCalledWith(
      9,
      undefined,
      7,
      [2, 4, 1]
    );
  });

  it.each([
    ["ballar yoxdur", undefined],
    ["say uyğun deyil", [3, 4]],
    ["maksimumdan böyükdür", [4, 4, 2]],
  ])("rədd edir: %s", async (_name, scores) => {
    await expect(
      admin.submissions.review({ id: 9, grade: 10, scores })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.updateSubmission).not.toHaveBeenCalled();
  });

  it("rubriksiz taskda qiymət əvvəlki kimidir və vacibdir", async () => {
    vi.mocked(db.getTaskById).mockResolvedValue({
      id: 50,
      rubric: null,
    } as never);
    await admin.submissions.review({ id: 9, grade: 8, scores: [1] });
    expect(db.updateSubmission).toHaveBeenCalledWith(9, undefined, 8, null);
    await expect(admin.submissions.review({ id: 9 })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });
});
