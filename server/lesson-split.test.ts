import { describe, expect, it } from "vitest";
import { splitLessons } from "../client/src/lib/dates";

const now = new Date("2026-12-14T12:00:00Z").getTime();

describe("splitLessons", () => {
  it("davam edən dərs gələcəkdə, bitmiş dərs keçmişdə qalır (ən yenisi birinci)", () => {
    const lessons = [
      { id: 1, endsAt: "2026-12-01T10:00:00Z" },
      { id: 2, endsAt: "2026-12-09T10:00:00Z" },
      { id: 3, endsAt: "2026-12-14T13:00:00Z" }, // davam edir
      { id: 4, endsAt: new Date("2026-12-20T10:00:00Z") },
    ];
    const { upcoming, past } = splitLessons(lessons, now);
    expect(upcoming.map(l => l.id)).toEqual([3, 4]);
    expect(past.map(l => l.id)).toEqual([2, 1]);
  });
});
