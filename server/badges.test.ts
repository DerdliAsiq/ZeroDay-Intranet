import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./db", async importOriginal => {
  const mod = await importOriginal<typeof import("./db")>();
  return {
    ...mod,
    getUserSpecialtyIds: vi.fn(),
    getUserById: vi.fn(),
    listBadges: vi.fn(async () => []),
    countBadges: vi.fn(),
    getBadgeById: vi.fn(),
    createBadge: vi.fn(),
    deleteBadge: vi.fn(),
    setBadgeImage: vi.fn(),
    listStudentBadges: vi.fn(async () => []),
    getBadgeAwardById: vi.fn(),
    createBadgeAward: vi.fn(),
    deleteBadgeAward: vi.fn(),
  };
});

import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import * as db from "./db";
import { fakePng, pngDataUrl } from "./pngFixture";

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
const design = {
  name: "Ayın tələbəsi",
  color: "amber",
  shape: "star",
} as const;
const badge = (extra: Record<string, unknown> = {}) =>
  ({ id: 4, specialtyId: 7, createdBy: MENTOR, ...extra }) as never;

// Mentorun ixtisası 7; tələbənin ixtisası "studentSpecialties".
let studentSpecialties = [7];

beforeEach(() => {
  vi.clearAllMocks();
  studentSpecialties = [7];
  vi.mocked(db.getUserSpecialtyIds).mockImplementation(async id =>
    id === STUDENT ? studentSpecialties : [7]
  );
  vi.mocked(db.getUserById).mockResolvedValue({
    id: STUDENT,
    role: "student",
  } as never);
  vi.mocked(db.getBadgeById).mockResolvedValue(badge());
  vi.mocked(db.countBadges).mockResolvedValue(0);
  vi.mocked(db.getBadgeAwardById).mockResolvedValue({
    id: 11,
    badgeId: 4,
    studentId: STUDENT,
  } as never);
});

describe("rozetlər — çeşid yaratmaq və silmək", () => {
  it("mentorun rozeti öz ixtisasına bağlanır", async () => {
    await call(MENTOR, "mentor").badges.create({ ...design, specialtyId: 99 });
    expect(db.createBadge).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Ayın tələbəsi",
        color: "amber",
        shape: "star",
        specialtyId: 7,
        createdBy: MENTOR,
      })
    );
  });

  it("admin ümumi (ixtisassız) rozet yarada bilir", async () => {
    await call(ADMIN, "admin").badges.create({ ...design, specialtyId: null });
    expect(db.createBadge).toHaveBeenCalledWith(
      expect.objectContaining({ specialtyId: null })
    );
  });

  it("tələbə rozet çeşidi yarada bilmir", async () => {
    await expect(
      call(STUDENT, "student").badges.create(design)
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.createBadge).not.toHaveBeenCalled();
  });

  it.each([
    ["rəng", { color: "#ff0000" }],
    ["şəkil", { shape: "<svg onload=x>" }],
    ["qısa ad", { name: "A" }],
  ])("etibarsız %s rədd edilir", async (_label, bad) => {
    await expect(
      call(MENTOR, "mentor").badges.create({ ...design, ...bad } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.createBadge).not.toHaveBeenCalled();
  });

  it("100 çeşiddən sonra yenisi qəbul olunmur", async () => {
    vi.mocked(db.countBadges).mockResolvedValue(100);
    await expect(
      call(MENTOR, "mentor").badges.create(design)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.createBadge).not.toHaveBeenCalled();
  });

  it("başqa ixtisasın mentoru çeşidi silə bilmir", async () => {
    vi.mocked(db.getUserSpecialtyIds).mockResolvedValue([8]);
    await expect(
      call(MENTOR, "mentor").badges.remove({ id: 4 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.deleteBadge).not.toHaveBeenCalled();
  });

  it("öz ixtisasındakı çeşidi silir", async () => {
    await call(MENTOR, "mentor").badges.remove({ id: 4 });
    expect(db.deleteBadge).toHaveBeenCalledWith(4);
  });
});

describe("rozetlər — öz şəkli", () => {
  const png = fakePng();

  it("yüklənən PNG xam base64 kimi saxlanır, hazır rəng və şəkil tələb olunmur", async () => {
    await call(MENTOR, "mentor").badges.create({
      name: "Klub loqosu",
      image: pngDataUrl(png),
    });
    expect(db.createBadge).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Klub loqosu",
        specialtyId: 7,
        imageData: png.toString("base64"),
        imageUpdatedAt: expect.any(Date),
      })
    );
  });

  it("hazır rozet şəkilsiz yaradılır", async () => {
    await call(MENTOR, "mentor").badges.create(design);
    expect(db.createBadge).toHaveBeenCalledWith(
      expect.objectContaining({ imageData: null, imageUpdatedAt: null })
    );
  });

  it.each([
    ["JPEG", "data:image/jpeg;base64,/9j/4AAQ"],
    ["PNG olmayan məzmun", pngDataUrl(Buffer.from("salam"))],
    ["çox böyük PNG", pngDataUrl(fakePng(256, 256, 160_000))],
  ])("yaratmada %s rədd edilir", async (_label, image) => {
    await expect(
      call(MENTOR, "mentor").badges.create({ ...design, image })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.createBadge).not.toHaveBeenCalled();
  });

  it("görseli dəyişmək: öz ixtisasında olur", async () => {
    await call(MENTOR, "mentor").badges.setImage({
      id: 4,
      image: pngDataUrl(png),
    });
    expect(db.setBadgeImage).toHaveBeenCalledWith(4, png.toString("base64"));
  });

  it("null göndərmək şəkli silir və hazır görünüşə qaytarır", async () => {
    await call(MENTOR, "mentor").badges.setImage({ id: 4, image: null });
    expect(db.setBadgeImage).toHaveBeenCalledWith(4, null);
  });

  it("tələbə və başqa ixtisasın mentoru görseli dəyişə bilmir", async () => {
    await expect(
      call(STUDENT, "student").badges.setImage({ id: 4, image: null })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    vi.mocked(db.getUserSpecialtyIds).mockResolvedValue([8]);
    await expect(
      call(MENTOR, "mentor").badges.setImage({
        id: 4,
        image: pngDataUrl(png),
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.setBadgeImage).not.toHaveBeenCalled();
  });

  it("etibarsız şəkil dəyişmədə də rədd edilir", async () => {
    await expect(
      call(MENTOR, "mentor").badges.setImage({
        id: 4,
        image: "data:image/png;base64,AAAA",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.setBadgeImage).not.toHaveBeenCalled();
  });
});

describe("rozetlər — vermək və geri almaq", () => {
  it("mentor öz ixtisasındakı tələbəyə rozet verir", async () => {
    await call(MENTOR, "mentor").badges.award({
      badgeId: 4,
      studentId: STUDENT,
    });
    expect(db.createBadgeAward).toHaveBeenCalledWith({
      badgeId: 4,
      studentId: STUDENT,
      awardedBy: MENTOR,
    });
  });

  it("tələbə rozet verə bilmir", async () => {
    await expect(
      call(STUDENT, "student").badges.award({ badgeId: 4, studentId: STUDENT })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.createBadgeAward).not.toHaveBeenCalled();
  });

  it("başqa ixtisasın tələbəsinə verilmir", async () => {
    studentSpecialties = [8];
    await expect(
      call(MENTOR, "mentor").badges.award({ badgeId: 4, studentId: STUDENT })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.createBadgeAward).not.toHaveBeenCalled();
  });

  it("admin istənilən tələbəyə verə bilir", async () => {
    studentSpecialties = [8];
    await call(ADMIN, "admin").badges.award({ badgeId: 4, studentId: STUDENT });
    expect(db.createBadgeAward).toHaveBeenCalled();
  });

  it("başqa ixtisasın rozet çeşidindən verilmir", async () => {
    vi.mocked(db.getBadgeById).mockResolvedValue(badge({ specialtyId: 8 }));
    await expect(
      call(MENTOR, "mentor").badges.award({ badgeId: 4, studentId: STUDENT })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.createBadgeAward).not.toHaveBeenCalled();
  });

  it("tələbə olmayan istifadəçiyə verilmir", async () => {
    vi.mocked(db.getUserById).mockResolvedValue({
      id: 5,
      role: "mentor",
    } as never);
    await expect(
      call(ADMIN, "admin").badges.award({ badgeId: 4, studentId: 5 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.createBadgeAward).not.toHaveBeenCalled();
  });

  it("eyni rozet ikinci dəfə verilmir", async () => {
    vi.mocked(db.createBadgeAward).mockRejectedValue({ code: "23505" });
    await expect(
      call(MENTOR, "mentor").badges.award({ badgeId: 4, studentId: STUDENT })
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("geri alma: öz ixtisasında olur, başqasında olmur", async () => {
    await call(MENTOR, "mentor").badges.revoke({ id: 11 });
    expect(db.deleteBadgeAward).toHaveBeenCalledWith(11);
    studentSpecialties = [8];
    await expect(
      call(MENTOR, "mentor").badges.revoke({ id: 11 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.deleteBadgeAward).toHaveBeenCalledTimes(1);
  });

  it("olmayan rozet qeydi tapılmadı verir", async () => {
    vi.mocked(db.getBadgeAwardById).mockResolvedValue(undefined);
    await expect(
      call(MENTOR, "mentor").badges.revoke({ id: 11 })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("rozetlər — görmək", () => {
  it("tələbə yalnız öz rozetlərini alır", async () => {
    await call(STUDENT, "student").badges.mine();
    expect(db.listStudentBadges).toHaveBeenCalledWith(STUDENT);
  });

  it("mentor çeşidləri ixtisası üzrə görür, admin hamısını", async () => {
    await call(MENTOR, "mentor").badges.list();
    expect(db.listBadges).toHaveBeenLastCalledWith([7]);
    await call(ADMIN, "admin").badges.list();
    expect(db.listBadges).toHaveBeenLastCalledWith(undefined);
  });

  it("tələbə çeşid siyahısını və başqasının rozetlərini görə bilmir", async () => {
    await expect(call(STUDENT, "student").badges.list()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      call(STUDENT, "student").badges.forStudent({ studentId: 9 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("mentor başqa ixtisasın tələbəsinin rozetlərini görə bilmir", async () => {
    studentSpecialties = [8];
    await expect(
      call(MENTOR, "mentor").badges.forStudent({ studentId: STUDENT })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.listStudentBadges).not.toHaveBeenCalled();
  });
});
