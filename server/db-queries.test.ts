import pg from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  dashboardStats,
  deleteLesson,
  deleteUserCascade,
  finalizeAttempt,
  getDb,
  getSubmissionById,
  listLessons,
  listSubmissions,
  saveAttendance,
  studentProgress,
} from "./db";

// Baza yoxdur: pg.Pool-un query/connect metodları tutulur və yaradılan SQL yoxlanılır.
const sqls: string[] = [];
let reply: (sql: string) => unknown[][] = () => [];
const query = async (q: { text: string } | string) => {
  const text = typeof q === "string" ? q : q.text;
  sqls.push(text);
  return { rows: reply(text), rowCount: 0 };
};
vi.spyOn(pg.Pool.prototype, "query").mockImplementation(query as never);
vi.spyOn(pg.Pool.prototype, "connect").mockImplementation((async () => ({
  query,
  release() {},
})) as never);
process.env.DATABASE_URL = "postgresql://u:p@127.0.0.1:1/x";

const lesson = (id: number, day: string) => [
  id,
  "ders",
  "i",
  "t",
  null,
  `${day} 10:00:00`,
  `${day} 11:00:00`,
  "active",
  null,
  1,
];

describe("db sorğuları", () => {
  beforeEach(() => {
    sqls.length = 0;
    reply = () => [];
  });

  it("boşdakı bağlantı qopanda proses yıxılmır", async () => {
    const db = (await getDb())!;
    expect(db.$client.listenerCount("error")).toBeGreaterThan(0);
  });

  it("dərslərdən ən yeniləri götürülür, artan sıra ilə qaytarılır", async () => {
    reply = () => [lesson(2, "2030-02-01"), lesson(1, "2030-01-01")];
    const rows = await listLessons();
    expect(sqls[0]).toContain('order by "lessons"."startsAt" desc');
    expect(rows.map(r => r.id)).toEqual([1, 2]);
  });

  it("müəllim siyahısında qiymət gözləyənlər birinci gəlir", async () => {
    await listSubmissions(undefined, undefined, undefined, [1], 2);
    await listSubmissions(undefined);
    await listSubmissions(5);
    expect(sqls[0]).toContain(
      'order by "submissions"."status", "submissions"."submittedAt" desc'
    );
    expect(sqls[1]).toContain(
      'order by "submissions"."status", "submissions"."submittedAt" desc'
    );
    expect(sqls[2]).toContain('order by "submissions"."submittedAt" desc');
  });

  it("gözləyən təhvil sayı serverdə hesablanır", async () => {
    reply = sql => (sql.includes("filter (where") ? [[500, 230]] : [[1]]);
    for (const specialtyIds of [undefined, [1]]) {
      const stats = await dashboardStats({ staff: true, specialtyIds });
      expect(stats).toMatchObject({ submissions: 500, pending: 230 });
    }
  });

  it("imtahan cavabları bir sorğu ilə yazılır", async () => {
    reply = sql => (sql.startsWith("update") ? [[1]] : []);
    const graded = [1, 2, 3].map(questionId => ({
      questionId,
      isCorrect: true,
      points: 1,
    }));
    await finalizeAttempt(1, { score: 3, graded });
    const inserts = sqls.filter(s => s.startsWith("insert"));
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toContain('excluded."isCorrect"');
    sqls.length = 0;
    await finalizeAttempt(1, { score: 0, graded: [] });
    expect(sqls.filter(s => s.startsWith("insert"))).toHaveLength(0);
  });

  it("istifadəçi silinəndə tapşırığın təyinat siyahısı boşaldılmır", async () => {
    await deleteUserCascade(7, 1);
    expect(sqls.some(s => s.startsWith('delete from "users"'))).toBe(true);
    // Boş siyahı "hamıya" deməkdir: şəxsi tapşırıq hamıya açılardı.
    expect(sqls.filter(s => s.includes('"assigneeIds"'))).toEqual([]);
  });

  it("təhvil yoxlananda fayl məzmunu oxunmur, yükləmədə oxunur", async () => {
    await getSubmissionById(1);
    await getSubmissionById(1, true);
    expect(sqls[0]).not.toContain('"fileData"');
    expect(sqls[1]).toContain('"fileData"');
  });

  it("yoklama bir sorğuda yazılır və 'gələcəyəm' işarəsinə toxunmur", async () => {
    await saveAttendance(5, [2, 3], [3]);
    expect(sqls).toHaveLength(1);
    expect(sqls[0]).toContain('on conflict ("lessonId","studentId")');
    expect(sqls[0]).toContain('"present" = excluded."present"');
    expect(sqls[0]).not.toContain('"coming" = ');
  });

  it("boş siyahıda yoklama sorğusu göndərilmir", async () => {
    await saveAttendance(5, [], []);
    expect(sqls).toHaveLength(0);
  });

  it("yoklaması olan dərs bir sorğuda qorunur", async () => {
    expect(await deleteLesson(5)).toBe(false);
    expect(sqls).toHaveLength(1);
    expect(sqls[0]).toContain("not exists");
    expect(sqls[0]).toContain('"present" is not null');
  });

  it("irəliləyiş: qaçırılan task yalnız vaxtı keçmiş, tələbəyə aid və təhvilsiz olandır", async () => {
    await studentProgress(2, [7], [7]);
    const missed = sqls.find(q => q.includes("not exists"))!;
    expect(missed).toContain('"dueAt" < now()');
    // Sütunlar cədvəl adı ilə olmalıdır: yoxsa "id" submissions.id kimi oxunar.
    expect(missed).toContain('"submissions"."taskId" = "tasks"."id"');
    expect(missed).toContain('"assigneeIds"');
    expect(missed).toContain('"createdAt" from "users"');
    // Mentor görünüşü: hər üç sorğu ixtisasla məhdudlaşır.
    expect(sqls).toHaveLength(3);
    for (const q of sqls) expect(q).toContain('"specialtyId"');
  });
});
