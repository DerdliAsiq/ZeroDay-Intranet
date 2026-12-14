import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./db", async importOriginal => {
  const mod = await importOriginal<typeof import("./db")>();
  return {
    ...mod,
    getLessonById: vi.fn(),
    getUserSpecialtyIds: vi.fn(),
    listStudents: vi.fn(),
    listLessonAttendance: vi.fn(async () => []),
    listAttendanceForStudent: vi.fn(async () => []),
    setAttendanceComing: vi.fn(),
    saveAttendance: vi.fn(),
    deleteLesson: vi.fn(),
  };
});

import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import * as db from "./db";
import { lessonIcs } from "../client/src/lib/ics";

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

const HOUR = 3600_000;
const lesson = (extra: Record<string, unknown> = {}) =>
  ({
    id: 5,
    specialtyId: 7,
    createdBy: ADMIN,
    status: "active",
    startsAt: new Date(Date.now() - HOUR),
    ...extra,
  }) as never;
const future = { startsAt: new Date(Date.now() + HOUR) };
const roster = [{ id: STUDENT, name: "Aysel", email: "a@x.az" }];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.getUserSpecialtyIds).mockResolvedValue([7]);
  vi.mocked(db.getLessonById).mockResolvedValue(lesson());
  vi.mocked(db.listStudents).mockResolvedValue(roster as never);
  vi.mocked(db.deleteLesson).mockResolvedValue(true);
});

describe("dərs davamiyyəti — tələbə", () => {
  it("başlamamış dərsə 'gələcəyəm' yazır", async () => {
    vi.mocked(db.getLessonById).mockResolvedValue(lesson(future));
    await call(STUDENT, "student").lessons.rsvp({ id: 5, coming: true });
    expect(db.setAttendanceComing).toHaveBeenCalledWith(5, STUDENT, true);
  });

  it("başlamış dərsdə işarə dəyişmir", async () => {
    await expect(
      call(STUDENT, "student").lessons.rsvp({ id: 5, coming: true })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.setAttendanceComing).not.toHaveBeenCalled();
  });

  it("başqa ixtisasın dərsinə yazıla bilmir", async () => {
    vi.mocked(db.getLessonById).mockResolvedValue(lesson(future));
    vi.mocked(db.getUserSpecialtyIds).mockResolvedValue([8]);
    await expect(
      call(STUDENT, "student").lessons.rsvp({ id: 5, coming: true })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("yalnız öz qeydlərini alır və yoklama siyahısını görə bilmir", async () => {
    await call(STUDENT, "student").lessons.myAttendance();
    expect(db.listAttendanceForStudent).toHaveBeenCalledWith(STUDENT);
    await expect(
      call(STUDENT, "student").lessons.attendance({ id: 5 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("dərs davamiyyəti — mentor", () => {
  it("dərsin ixtisasındakı tələbələri e-poçtsuz qaytarır", async () => {
    vi.mocked(db.listLessonAttendance).mockResolvedValue([
      { studentId: STUDENT, coming: true, present: null },
    ]);
    const res = await call(MENTOR, "mentor").lessons.attendance({ id: 5 });
    expect(db.listStudents).toHaveBeenCalledWith([7]);
    expect(res).toEqual([
      { id: STUDENT, name: "Aysel", coming: true, present: null },
    ]);
  });

  it("başqa ixtisasın mentoru yoklama apara bilmir", async () => {
    vi.mocked(db.getUserSpecialtyIds).mockResolvedValue([8]);
    await expect(
      call(MENTOR, "mentor").lessons.markAttendance({
        id: 5,
        presentIds: [STUDENT],
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.saveAttendance).not.toHaveBeenCalled();
  });

  it("ümumi dərsdə başqasının dərsinin mentoru yalnız öz tələbələrini görür", async () => {
    vi.mocked(db.getLessonById).mockResolvedValue(
      lesson({ specialtyId: null })
    );
    await call(MENTOR, "mentor").lessons.attendance({ id: 5 });
    expect(db.listStudents).toHaveBeenLastCalledWith([7]);
    await call(ADMIN, "admin").lessons.attendance({ id: 5 });
    expect(db.listStudents).toHaveBeenLastCalledWith(undefined);
  });

  it("yalnız siyahıdakı tələbələri saxlayır", async () => {
    await call(MENTOR, "mentor").lessons.markAttendance({
      id: 5,
      presentIds: [STUDENT, 999],
    });
    expect(db.saveAttendance).toHaveBeenCalledWith(5, [STUDENT], [STUDENT]);
  });

  it("başlamamış dərsdə yoklama aparılmır", async () => {
    vi.mocked(db.getLessonById).mockResolvedValue(lesson(future));
    await expect(
      call(MENTOR, "mentor").lessons.markAttendance({ id: 5, presentIds: [] })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("yoklaması olan dərs silinmir", async () => {
    vi.mocked(db.deleteLesson).mockResolvedValue(false);
    await expect(
      call(ADMIN, "admin").lessons.remove({ id: 5 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("təqvim faylı", () => {
  it("vaxtı UTC ilə yazır və xüsusi işarələri qoruyur", () => {
    const ics = lessonIcs(
      {
        id: 5,
        title: "Web; SQL, XSS",
        instructor: "Əli\nVəli",
        room: null,
        startsAt: "2026-12-20T14:00:00+04:00",
        endsAt: new Date("2026-12-20T11:30:00Z"),
      },
      new Date("2026-12-15T00:00:00Z")
    );
    expect(ics.split("\r\n")).toEqual([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//ZeroDay//Intranet//AZ",
      "BEGIN:VEVENT",
      "UID:lesson-5@zeroday",
      "DTSTAMP:20261215T000000Z",
      "DTSTART:20261220T100000Z",
      "DTEND:20261220T113000Z",
      "SUMMARY:Web\\; SQL\\, XSS",
      "LOCATION:Onlayn",
      "DESCRIPTION:Əli\\nVəli",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ]);
  });
});
