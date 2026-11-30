import { describe, expect, it } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { exams, lessons, tasks } from "../drizzle/schema";
import { specialtyScope } from "./db";

// Digər testlər bazanı mock-layır və SQL-i heç vaxt yaratmır; bu test isə həqiqi SQL-i bazasız
// yaradır. Səbəb: `= ANY(${ids})` drizzle-də "ANY(($1))" olurdu və Postgres
// "malformed array literal" xətası verirdi — ixtisaslı tələbələrin heç bir səhifəsi yüklənmirdi.
const dialect = new PgDialect();
const render = (ids: number[], column = tasks.specialtyId) => dialect.sqlToQuery(specialtyScope(column, ids));

describe("ixtisas filtri SQL", () => {
  it("bir ixtisas: IN ($1), ANY(( yoxdur", () => {
    const q = render([1]);
    expect(q.sql).not.toContain("ANY(");
    expect(q.sql).toBe('("tasks"."specialtyId" is null or "tasks"."specialtyId" in ($1))');
    expect(q.params).toEqual([1]);
  });

  it("bir neçə ixtisas: IN ($1, $2)", () => {
    const q = render([1, 3]);
    expect(q.sql).toContain('"tasks"."specialtyId" in ($1, $2)');
    expect(q.params).toEqual([1, 3]);
  });

  it("boş siyahı heç nə göstərmir", () => {
    expect(render([]).sql).toBe("1 = 0");
  });

  it("dərs və imtahan sütunları üçün də işləyir", () => {
    expect(render([2], lessons.specialtyId).sql).toContain('"lessons"."specialtyId" in ($1)');
    expect(render([2], exams.specialtyId).sql).toContain('"exams"."specialtyId" in ($1)');
  });
});
