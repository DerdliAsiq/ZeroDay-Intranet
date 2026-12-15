import {
  type SQL,
  and,
  desc,
  eq,
  getTableColumns,
  inArray,
  isNull,
  ne,
  or,
  sql,
} from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  ExamAnswerValue,
  InsertExam,
  auditLog,
  badgeAwards,
  badges,
  InsertExamQuestion,
  InsertBadge,
  InsertBadgeAward,
  InsertLesson,
  InsertResource,
  InsertSubmission,
  InsertTask,
  InsertUser,
  examAnswers,
  examAttempts,
  examQuestions,
  exams,
  lessonAttendance,
  lessons,
  resources,
  specialties,
  submissions,
  tasks,
  userSpecialties,
  users,
} from "../drizzle/schema";
import { withTls } from "./pgUrl";

export type AccountStatus = "pending" | "approved" | "rejected";

// İxtisas filtri: ümumi (NULL) qeydlər + istifadəçinin ixtisasları; boş siyahı = heç nə.
// Diqqət: `= ANY(${ids})` yazmayın — drizzle JS massivini "($1, $2)" siyahısına açır və
// Postgres "malformed array literal" xətası verir. inArray düzgün "IN ($1, $2)" yaradır.
export function specialtyScope(column: AnyPgColumn, ids: number[]): SQL {
  if (ids.length === 0) return sql`1 = 0`;
  return or(isNull(column), inArray(column, ids))!;
}

// Mentorun görə biləcəyi təhvillər: öz ixtisaslarının tapşırıqları; ümumi (NULL) tapşırıqda isə
// yalnız özünün yaratdığı tapşırıq və ya tələbə ilə ortaq ixtisas (başqa ixtisasın tələbəsi görünmür).
export function staffSubmissionScope(ids: number[], viewerId?: number): SQL {
  if (ids.length === 0) return sql`1 = 0`;
  const generalVisible =
    viewerId === undefined
      ? sql`EXISTS (SELECT 1 FROM "user_specialties" us WHERE us."userId" = ${submissions.studentId} AND ${inArray(sql`us."specialtyId"`, ids)})`
      : or(
          eq(tasks.createdBy, viewerId),
          sql`EXISTS (SELECT 1 FROM "user_specialties" us WHERE us."userId" = ${submissions.studentId} AND ${inArray(sql`us."specialtyId"`, ids)})`
        )!;
  return or(
    inArray(tasks.specialtyId, ids),
    and(isNull(tasks.specialtyId), generalVisible)
  )!;
}

const DEFAULT_LIST_LIMIT = 200;

let _db: ReturnType<typeof drizzle> | null = null;
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(withTls(process.env.DATABASE_URL));
      // Dinləyicisiz "error" boşdakı bağlantı qopanda bütün prosesi yıxır.
      _db.$client.on("error", e =>
        console.error("[db] idle client error:", e.message)
      );
    } catch {
      _db = null;
    }
  }
  return _db;
}

export async function listSpecialties() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(specialties).orderBy(specialties.name);
}

export async function createSpecialty(name: string) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const rows = await db
    .insert(specialties)
    .values({ name: name.trim() })
    .returning();
  return rows[0];
}

export async function renameSpecialty(id: number, name: string) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db
    .update(specialties)
    .set({ name: name.trim() })
    .where(eq(specialties.id, id));
}

export async function countSpecialtyUsage(id: number) {
  const db = await getDb();
  if (!db) return 0;
  const [t, l, u, e, r, b] = await Promise.all([
    db
      .select({ n: sql<number>`count(*)` })
      .from(tasks)
      .where(eq(tasks.specialtyId, id)),
    db
      .select({ n: sql<number>`count(*)` })
      .from(lessons)
      .where(eq(lessons.specialtyId, id)),
    db
      .select({ n: sql<number>`count(*)` })
      .from(userSpecialties)
      .where(eq(userSpecialties.specialtyId, id)),
    db
      .select({ n: sql<number>`count(*)` })
      .from(exams)
      .where(eq(exams.specialtyId, id)),
    db
      .select({ n: sql<number>`count(*)` })
      .from(resources)
      .where(eq(resources.specialtyId, id)),
    db
      .select({ n: sql<number>`count(*)` })
      .from(badges)
      .where(eq(badges.specialtyId, id)),
  ]);
  return (
    Number(t[0]?.n ?? 0) +
    Number(l[0]?.n ?? 0) +
    Number(u[0]?.n ?? 0) +
    Number(e[0]?.n ?? 0) +
    Number(r[0]?.n ?? 0) +
    Number(b[0]?.n ?? 0)
  );
}

export async function deleteSpecialty(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.delete(specialties).where(eq(specialties.id, id));
}

export type JoinSpecialtyResult = "added" | "exists" | "not_found";

// Tələbənin özünün ixtisasa qoşulması: yalnız əlavə edir, heç vaxt silmir.
export async function addUserSpecialty(
  userId: number,
  specialtyId: number
): Promise<JoinSpecialtyResult> {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const exists = await db
    .select({ id: specialties.id })
    .from(specialties)
    .where(eq(specialties.id, specialtyId))
    .limit(1);
  if (!exists.length) return "not_found";
  const inserted = await db
    .insert(userSpecialties)
    .values({ userId, specialtyId })
    .onConflictDoNothing()
    .returning({ userId: userSpecialties.userId });
  return inserted.length ? "added" : "exists";
}

// Qeydiyyat: istifadəçi və seçdiyi ixtisaslar bir tranzaksiyada yazılır.
// Mövcud olmayan ixtisas ID-si olarsa heç nə yazılmır ("not_found").
export async function createUserWithSpecialties(
  v: InsertUser,
  specialtyIds: number[]
): Promise<{ user: typeof users.$inferSelect } | "not_found"> {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const unique = Array.from(new Set(specialtyIds));
  return db.transaction(async tx => {
    if (unique.length) {
      const found = await tx
        .select({ id: specialties.id })
        .from(specialties)
        .where(inArray(specialties.id, unique));
      if (found.length !== unique.length) return "not_found" as const;
    }
    const [user] = await tx.insert(users).values(v).returning();
    if (unique.length) {
      await tx
        .insert(userSpecialties)
        .values(unique.map(specialtyId => ({ userId: user.id, specialtyId })));
    }
    return { user };
  });
}

export async function getUserSpecialtyIds(userId: number): Promise<number[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({ specialtyId: userSpecialties.specialtyId })
    .from(userSpecialties)
    .where(eq(userSpecialties.userId, userId));
  return rows.map(r => r.specialtyId);
}

export async function listAllUserSpecialties() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      userId: userSpecialties.userId,
      specialtyId: userSpecialties.specialtyId,
      name: specialties.name,
    })
    .from(userSpecialties)
    .leftJoin(specialties, eq(userSpecialties.specialtyId, specialties.id));
}

export async function setUserSpecialties(
  userId: number,
  specialtyIds: number[]
) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.transaction(async tx => {
    await tx.delete(userSpecialties).where(eq(userSpecialties.userId, userId));
    const unique = Array.from(new Set(specialtyIds));
    if (unique.length) {
      await tx
        .insert(userSpecialties)
        .values(unique.map(specialtyId => ({ userId, specialtyId })));
    }
  });
}

export async function getUserById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const r = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return r[0];
}

export async function getUserByEmail(email: string) {
  const db = await getDb();
  if (!db) return undefined;
  const r = await db
    .select()
    .from(users)
    .where(eq(users.email, email.toLowerCase().trim()))
    .limit(1);
  return r[0];
}

export async function getUserByUsername(username: string) {
  const db = await getDb();
  if (!db) return undefined;
  const r = await db
    .select()
    .from(users)
    .where(eq(users.username, username.toLowerCase().trim()))
    .limit(1);
  return r[0];
}

export async function getUserByIdentifier(identifier: string) {
  const value = identifier.trim();
  return value.includes("@") ? getUserByEmail(value) : getUserByUsername(value);
}

export async function listPendingUsers(limit = DEFAULT_LIST_LIMIT, offset = 0) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(users)
    .where(eq(users.status, "pending"))
    .orderBy(users.createdAt)
    .limit(limit)
    .offset(offset);
}

export async function listUsers(limit = DEFAULT_LIST_LIMIT, offset = 0) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(users)
    .orderBy(desc(users.createdAt))
    .limit(limit)
    .offset(offset);
}

export async function createUser(v: InsertUser) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const rows = await db.insert(users).values(v).returning();
  return rows[0];
}

export async function setUserStatus(id: number, status: AccountStatus) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  // Durum değişince oturumları geçersiz kıl: onay/red sonrası eski JWT'ler çalışmasın.
  return db
    .update(users)
    .set({
      status,
      updatedAt: new Date(),
      sessionVersion: sql`${users.sessionVersion} + 1`,
    })
    .where(eq(users.id, id));
}

export async function setUserRole(
  id: number,
  role: "admin" | "mentor" | "student"
) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.update(users).set({ role }).where(eq(users.id, id));
}

export async function listStudents(specialtyIds?: number[]) {
  const db = await getDb();
  if (!db) return [];
  if (specialtyIds !== undefined && specialtyIds.length === 0) return [];
  const base = db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .leftJoin(userSpecialties, eq(userSpecialties.userId, users.id));
  // Yalnız təsdiqlənmiş tələbələr: gözləyən və rədd edilmiş hesaba tapşırıq verilməsin.
  const student = and(eq(users.role, "student"), eq(users.status, "approved"));
  const where =
    specialtyIds === undefined
      ? student
      : and(student, inArray(userSpecialties.specialtyId, specialtyIds));
  return base
    .where(where)
    .orderBy(users.name)
    .groupBy(users.id, users.name, users.email);
}

// Yeni sessionVersion qaytarır ki, şifrəni dəyişən istifadəçiyə yeni token verilə bilsin.
export async function updateUserPassword(
  id: number,
  passwordHash: string
): Promise<number | undefined> {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const rows = await db
    .update(users)
    .set({ passwordHash, sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(eq(users.id, id))
    .returning({ sessionVersion: users.sessionVersion });
  return rows[0]?.sessionVersion;
}

// İstifadəçinin bütün token'lərini etibarsız edir (çıxışda).
export async function bumpSessionVersion(id: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(users)
    .set({ sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(eq(users.id, id));
}

export async function touchLastSignIn(id: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(users)
    .set({ lastSignedIn: new Date() })
    .where(eq(users.id, id));
}

// İstifadəçinin öz işləri (təhvillər, imtahan cəhdləri) silinir. Yaratdığı tapşırıq, dərs və
// imtahanlar isə silən admin'ə keçir — əks halda mentoru silmək bütün tələbələrin təhvil və
// imtahan nəticələrini də silirdi (createdBy FK cascade).
export async function deleteUserCascade(id: number, reassignTo: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.transaction(async tx => {
    await tx.delete(submissions).where(eq(submissions.studentId, id));
    await tx
      .update(tasks)
      .set({ createdBy: reassignTo })
      .where(eq(tasks.createdBy, id));
    await tx
      .update(lessons)
      .set({ createdBy: reassignTo })
      .where(eq(lessons.createdBy, id));
    await tx
      .update(exams)
      .set({ createdBy: reassignTo })
      .where(eq(exams.createdBy, id));
    // Təsdiqlənmiş linklər qalsın; gözləyən təkliflər istifadəçi ilə birlikdə silinir (cascade).
    await tx
      .update(resources)
      .set({ createdBy: reassignTo })
      .where(and(eq(resources.createdBy, id), eq(resources.approved, true)));
    // assigneeIds-dən çıxarılmır: siyahı boşalsa tapşırıq "hamıya" açılardı; ID təkrar istifadə olunmur.
    await tx.delete(users).where(eq(users.id, id));
  });
}

export async function listTasks(
  opts: {
    includeArchived?: boolean;
    userId?: number;
    staff?: boolean;
    onlyUnexpired?: boolean;
    limit?: number;
    offset?: number;
    specialtyIds?: number[];
  } = {}
) {
  const db = await getDb();
  if (!db) return [];
  const limit = opts.limit ?? DEFAULT_LIST_LIMIT;
  const conds = [];
  if (opts.specialtyIds !== undefined) {
    conds.push(specialtyScope(tasks.specialtyId, opts.specialtyIds));
  }
  if (!opts.includeArchived) conds.push(eq(tasks.status, "active"));
  if (opts.onlyUnexpired)
    conds.push(sql`("tasks"."dueAt" IS NULL OR "tasks"."dueAt" >= now())`);
  if (!opts.staff && opts.userId !== undefined) {
    conds.push(
      sql`("tasks"."assigneeIds" IS NULL OR cardinality("tasks"."assigneeIds") = 0 OR ${opts.userId} = ANY("tasks"."assigneeIds"))`
    );
  }
  const offset = opts.offset ?? 0;
  if (conds.length === 0)
    return db
      .select()
      .from(tasks)
      .orderBy(desc(tasks.createdAt))
      .limit(limit)
      .offset(offset);
  return db
    .select()
    .from(tasks)
    .where(conds.length === 1 ? conds[0] : and(...conds))
    .orderBy(desc(tasks.createdAt))
    .limit(limit)
    .offset(offset);
}

export async function setTaskStatus(id: number, status: "active" | "archived") {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.update(tasks).set({ status }).where(eq(tasks.id, id));
}

export async function createTask(v: InsertTask) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const rows = await db.insert(tasks).values(v).returning();
  return rows[0];
}

export async function countPendingSubmissionsByTask(taskId: number) {
  const db = await getDb();
  if (!db) return 0;
  const r = await db
    .select({ n: sql<number>`count(*)` })
    .from(submissions)
    .where(
      and(eq(submissions.taskId, taskId), ne(submissions.status, "reviewed"))
    );
  return Number(r[0]?.n ?? 0);
}

export async function deleteTaskWithSubmissions(taskId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.transaction(async tx => {
    // Tapşırıq sətri kilidlənir: bu arada yeni təhvil yazıla bilmir (FK yoxlaması gözləyir),
    // sonra qiymətləndirilməmiş təhvil yenidən sayılır.
    await tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(eq(tasks.id, taskId))
      .for("update");
    const [pending] = await tx
      .select({ n: sql<number>`count(*)` })
      .from(submissions)
      .where(
        and(eq(submissions.taskId, taskId), ne(submissions.status, "reviewed"))
      );
    if (Number(pending?.n ?? 0) > 0) return false;
    await tx.delete(submissions).where(eq(submissions.taskId, taskId));
    await tx.delete(tasks).where(eq(tasks.id, taskId));
    return true;
  });
}

// Fayl məzmunu (27MB-a qədər) yalnız yükləmədə oxunur.
export async function getSubmissionById(id: number, withFile = false) {
  const db = await getDb();
  if (!db) return undefined;
  const r = await db
    .select({
      ...getTableColumns(submissions),
      fileData: withFile ? submissions.fileData : sql<string | null>`null`,
    })
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);
  return r[0];
}

export async function listSubmissions(
  studentId?: number,
  limit = DEFAULT_LIST_LIMIT,
  offset = 0,
  specialtyIds?: number[],
  viewerId?: number
) {
  const db = await getDb();
  if (!db) return [];
  const base = db
    .select({
      id: submissions.id,
      taskId: submissions.taskId,
      studentId: submissions.studentId,
      note: submissions.note,
      fileName: submissions.fileName,
      fileType: submissions.fileType,
      fileSize: submissions.fileSize,
      status: submissions.status,
      feedback: submissions.feedback,
      grade: submissions.grade,
      rubricScores: submissions.rubricScores,
      taskRubric: tasks.rubric,
      submittedAt: submissions.submittedAt,
      reviewedAt: submissions.reviewedAt,
      studentName: users.name,
      studentEmail: users.email,
      taskTitle: tasks.title,
      taskStatus: tasks.status,
      taskSpecialtyId: tasks.specialtyId,
    })
    .from(submissions)
    .leftJoin(users, eq(submissions.studentId, users.id))
    .leftJoin(tasks, eq(submissions.taskId, tasks.id));
  if (studentId)
    return base
      .where(eq(submissions.studentId, studentId))
      .orderBy(desc(submissions.submittedAt))
      .limit(limit)
      .offset(offset);
  // Müəllim siyahısı: qiymət gözləyənlər əvvəl gəlir ki, limitdən kənarda qalmasın.
  const order = [submissions.status, desc(submissions.submittedAt)];
  if (specialtyIds !== undefined) {
    const cond = staffSubmissionScope(specialtyIds, viewerId);
    return base
      .where(cond)
      .orderBy(...order)
      .limit(limit)
      .offset(offset);
  }
  return base
    .orderBy(...order)
    .limit(limit)
    .offset(offset);
}

export async function createSubmission(v: InsertSubmission) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.insert(submissions).values(v);
}

export async function listLessons(
  includeArchived = false,
  limit = DEFAULT_LIST_LIMIT,
  offset = 0,
  specialtyIds?: number[]
) {
  const db = await getDb();
  if (!db) return [];
  const conds = [];
  if (!includeArchived) conds.push(eq(lessons.status, "active"));
  if (specialtyIds !== undefined) {
    conds.push(specialtyScope(lessons.specialtyId, specialtyIds));
  }
  // Ən yeni dərslər götürülür: artan sıra ilə limit gələcək dərsləri kəsirdi.
  const rows = await db
    .select()
    .from(lessons)
    .where(and(...conds))
    .orderBy(desc(lessons.startsAt))
    .limit(limit)
    .offset(offset);
  return rows.reverse();
}

export async function getLessonById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const r = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1);
  return r[0];
}

export async function setLessonStatus(
  id: number,
  status: "active" | "archived"
) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.update(lessons).set({ status }).where(eq(lessons.id, id));
}

// Yoklaması olan dərs silinmir (false qaytarır): davamiyyət tarixçəsi itməsin.
export async function deleteLesson(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const rows = await db
    .delete(lessons)
    .where(
      and(
        eq(lessons.id, id),
        sql`not exists (select 1 from ${lessonAttendance} where ${lessonAttendance.lessonId} = ${id} and ${lessonAttendance.present} is not null)`
      )
    )
    .returning({ id: lessons.id });
  return rows.length > 0;
}

export async function listAttendanceForStudent(studentId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      lessonId: lessonAttendance.lessonId,
      coming: lessonAttendance.coming,
      present: lessonAttendance.present,
    })
    .from(lessonAttendance)
    .where(eq(lessonAttendance.studentId, studentId));
}

export async function listLessonAttendance(lessonId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      studentId: lessonAttendance.studentId,
      coming: lessonAttendance.coming,
      present: lessonAttendance.present,
    })
    .from(lessonAttendance)
    .where(eq(lessonAttendance.lessonId, lessonId));
}

export async function setAttendanceComing(
  lessonId: number,
  studentId: number,
  coming: boolean
) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  await db
    .insert(lessonAttendance)
    .values({ lessonId, studentId, coming })
    .onConflictDoUpdate({
      target: [lessonAttendance.lessonId, lessonAttendance.studentId],
      set: { coming },
    });
}

export async function saveAttendance(
  lessonId: number,
  studentIds: number[],
  presentIds: number[]
) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  if (studentIds.length === 0) return;
  const present = new Set(presentIds);
  await db
    .insert(lessonAttendance)
    .values(
      studentIds.map(studentId => ({
        lessonId,
        studentId,
        present: present.has(studentId),
      }))
    )
    .onConflictDoUpdate({
      target: [lessonAttendance.lessonId, lessonAttendance.studentId],
      set: { present: sql`excluded."present"` },
    });
}

export async function createLesson(v: InsertLesson) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.insert(lessons).values(v);
}

export async function getTaskById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const r = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
  return r[0];
}

export async function updateSubmission(
  id: number,
  feedback: string | undefined,
  grade: number,
  rubricScores: number[] | null = null
) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db
    .update(submissions)
    .set({
      status: "reviewed",
      feedback: feedback ?? null,
      grade,
      rubricScores,
      fileData: null,
      fileSize: null,
      reviewedAt: new Date(),
    })
    .where(eq(submissions.id, id));
}

// Bir tələbənin irəliləyişi. viewerSpecialtyIds: mentor baxanda yalnız öz ixtisası və ümumi qeydlər.
// Siyahılar limitsizdir: bir tələbənin qeydləri azdır, limit saylar və ortalamanı səhv edərdi.
export async function studentProgress(
  studentId: number,
  studentSpecialtyIds: number[],
  viewerSpecialtyIds?: number[]
) {
  const db = await getDb();
  if (!db) return { work: [], missed: [], attendance: [] };
  const visible = (column: AnyPgColumn) =>
    viewerSpecialtyIds === undefined
      ? undefined
      : specialtyScope(column, viewerSpecialtyIds);
  const [work, missed, attendance] = await Promise.all([
    db
      .select({
        taskId: tasks.id,
        title: tasks.title,
        status: submissions.status,
        grade: submissions.grade,
        submittedAt: submissions.submittedAt,
      })
      .from(submissions)
      .innerJoin(tasks, eq(submissions.taskId, tasks.id))
      .where(
        and(eq(submissions.studentId, studentId), visible(tasks.specialtyId))
      )
      .orderBy(desc(submissions.submittedAt)),
    // Qaçırılan: vaxtı keçib, tələbəyə aiddir, təhvil yoxdur. Qeydiyyatdan əvvəlki tasklar sayılmır.
    db
      .select({ taskId: tasks.id, title: tasks.title, dueAt: tasks.dueAt })
      .from(tasks)
      .where(
        and(
          specialtyScope(tasks.specialtyId, studentSpecialtyIds),
          visible(tasks.specialtyId),
          sql`("tasks"."assigneeIds" IS NULL OR cardinality("tasks"."assigneeIds") = 0 OR ${studentId} = ANY("tasks"."assigneeIds"))`,
          sql`"tasks"."dueAt" < now()`,
          sql`"tasks"."dueAt" > (select "createdAt" from "users" where "users"."id" = ${studentId})`,
          sql`not exists (select 1 from ${submissions} where ${submissions.taskId} = ${tasks.id} and ${submissions.studentId} = ${studentId})`
        )
      )
      .orderBy(desc(tasks.dueAt)),
    db
      .select({
        lessonId: lessons.id,
        title: lessons.title,
        startsAt: lessons.startsAt,
        present: lessonAttendance.present,
      })
      .from(lessonAttendance)
      .innerJoin(lessons, eq(lessonAttendance.lessonId, lessons.id))
      .where(
        and(
          eq(lessonAttendance.studentId, studentId),
          sql`${lessonAttendance.present} is not null`,
          visible(lessons.specialtyId)
        )
      )
      .orderBy(desc(lessons.startsAt)),
  ]);
  return { work, missed, attendance };
}

// ownerId verilərsə (tələbə): təsdiqlənmişlər və öz təklifləri. Heyət ixtisası üzrə hamısını görür.
export async function listResources(specialtyIds?: number[], ownerId?: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: resources.id,
      title: resources.title,
      url: resources.url,
      description: resources.description,
      specialtyId: resources.specialtyId,
      approved: resources.approved,
      createdBy: resources.createdBy,
      createdAt: resources.createdAt,
      authorName: users.name,
    })
    .from(resources)
    .leftJoin(users, eq(resources.createdBy, users.id))
    .where(
      and(
        specialtyIds === undefined
          ? undefined
          : specialtyScope(resources.specialtyId, specialtyIds),
        ownerId === undefined
          ? undefined
          : or(eq(resources.approved, true), eq(resources.createdBy, ownerId))
      )
    )
    .orderBy(resources.approved, desc(resources.createdAt))
    .limit(DEFAULT_LIST_LIMIT);
}

export async function getResourceById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const r = await db
    .select()
    .from(resources)
    .where(eq(resources.id, id))
    .limit(1);
  return r[0];
}

export async function createResource(v: InsertResource) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  await db.insert(resources).values(v);
}

export async function countPendingResources(userId: number) {
  const db = await getDb();
  if (!db) return 0;
  const r = await db
    .select({ n: sql<number>`count(*)` })
    .from(resources)
    .where(and(eq(resources.createdBy, userId), eq(resources.approved, false)));
  return Number(r[0]?.n ?? 0);
}

export async function approveResource(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  await db
    .update(resources)
    .set({ approved: true })
    .where(eq(resources.id, id));
}

export async function deleteResource(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  await db.delete(resources).where(eq(resources.id, id));
}

// Şəkil (base64, onlarla KB) siyahılara düşmür: yalnız "var" bilgisi və sürüm gedir,
// şəklin özü /api/badge-image/:id ünvanından gəlir.
const { imageData: _imageData, ...badgeColumns } = getTableColumns(badges);
const hasImage = sql<boolean>`${badges.imageData} is not null`;

// Rozet çeşidləri: ixtisas üzrə (ümumilər daxil) və neçə tələbədə olduğu ilə.
export async function listBadges(specialtyIds?: number[]) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      ...badgeColumns,
      hasImage,
      awardCount: sql<number>`count(${badgeAwards.id})::int`,
    })
    .from(badges)
    .leftJoin(badgeAwards, eq(badgeAwards.badgeId, badges.id))
    .where(
      specialtyIds === undefined
        ? undefined
        : specialtyScope(badges.specialtyId, specialtyIds)
    )
    .groupBy(badges.id)
    .orderBy(badges.name)
    .limit(DEFAULT_LIST_LIMIT);
}

export async function countBadges() {
  const db = await getDb();
  if (!db) return 0;
  const r = await db.select({ n: sql<number>`count(*)` }).from(badges);
  return Number(r[0]?.n ?? 0);
}

export async function getBadgeById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const r = await db
    .select(badgeColumns)
    .from(badges)
    .where(eq(badges.id, id))
    .limit(1);
  return r[0];
}

// Şəkil ünvanı üçün: yalnız lazım olan sütunlar (şəkil daxil).
export async function getBadgeImage(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const r = await db
    .select({
      id: badges.id,
      specialtyId: badges.specialtyId,
      imageData: badges.imageData,
    })
    .from(badges)
    .where(eq(badges.id, id))
    .limit(1);
  return r[0];
}

export async function setBadgeImage(id: number, imageData: string | null) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  await db
    .update(badges)
    .set({ imageData, imageUpdatedAt: imageData ? new Date() : null })
    .where(eq(badges.id, id));
}

export async function hasBadgeAward(studentId: number, badgeId: number) {
  const db = await getDb();
  if (!db) return false;
  const r = await db
    .select({ id: badgeAwards.id })
    .from(badgeAwards)
    .where(
      and(
        eq(badgeAwards.studentId, studentId),
        eq(badgeAwards.badgeId, badgeId)
      )
    )
    .limit(1);
  return r.length > 0;
}

export async function createBadge(v: InsertBadge) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  await db.insert(badges).values(v);
}

// Çeşid silinəndə tələbələrdəki rozetlər də silinir (cascade).
export async function deleteBadge(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  await db.delete(badges).where(eq(badges.id, id));
}

export async function listStudentBadges(studentId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: badgeAwards.id,
      badgeId: badges.id,
      name: badges.name,
      description: badges.description,
      color: badges.color,
      shape: badges.shape,
      hasImage,
      imageUpdatedAt: badges.imageUpdatedAt,
      createdAt: badgeAwards.createdAt,
    })
    .from(badgeAwards)
    .innerJoin(badges, eq(badgeAwards.badgeId, badges.id))
    .where(eq(badgeAwards.studentId, studentId))
    .orderBy(desc(badgeAwards.createdAt))
    .limit(DEFAULT_LIST_LIMIT);
}

export async function getBadgeAwardById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const r = await db
    .select()
    .from(badgeAwards)
    .where(eq(badgeAwards.id, id))
    .limit(1);
  return r[0];
}

export async function createBadgeAward(v: InsertBadgeAward) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  await db.insert(badgeAwards).values(v);
}

export async function deleteBadgeAward(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  await db.delete(badgeAwards).where(eq(badgeAwards.id, id));
}

export async function createAuditEntry(v: typeof auditLog.$inferInsert) {
  const db = await getDb();
  if (!db) return;
  await db.insert(auditLog).values(v);
}

export async function listAuditLog(limit = DEFAULT_LIST_LIMIT, offset = 0) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(auditLog)
    .orderBy(desc(auditLog.id))
    .limit(limit)
    .offset(offset);
}

// Təsdiqlənmiş tələbə sayı. undefined = hamısı, [] = heç kim. Bir neçə ixtisaslı tələbə bir dəfə sayılır.
export async function countStudents(ids?: number[]) {
  const db = await getDb();
  if (!db) return [{ n: 0 }];
  const student = and(eq(users.role, "student"), eq(users.status, "approved"));
  const q = db
    .select({ n: sql<number>`count(distinct ${users.id})` })
    .from(users);
  if (ids === undefined) return q.where(student);
  if (ids.length === 0) return [{ n: 0 }];
  return q
    .innerJoin(userSpecialties, eq(userSpecialties.userId, users.id))
    .where(and(student, inArray(userSpecialties.specialtyId, ids)));
}

export async function dashboardStats(
  opts: {
    userId?: number;
    staff?: boolean;
    specialtyIds?: number[];
    prefetched?: {
      tasks?: { id: number }[];
      submissions?: { taskId: number }[];
    };
  } = {}
) {
  const db = await getDb();
  if (!db)
    return { tasks: 0, submissions: 0, pending: 0, lessons: 0, students: 0 };

  const scope = (column: AnyPgColumn, ids?: number[]) =>
    ids === undefined ? undefined : specialtyScope(column, ids);
  const combine = (
    base: ReturnType<typeof eq>,
    extra?: ReturnType<typeof sql>
  ) => (extra === undefined ? base : and(base, extra));

  const ids = opts.specialtyIds;
  if (opts.staff || opts.userId === undefined) {
    const taskCond = combine(
      eq(tasks.status, "active"),
      scope(tasks.specialtyId, ids)
    );
    const subCond =
      ids === undefined ? undefined : staffSubmissionScope(ids, opts.userId);
    const lessonCond = combine(
      eq(lessons.status, "active"),
      scope(lessons.specialtyId, ids)
    );
    const subCount = {
      n: sql<number>`count(*)`,
      pending: sql<number>`count(*) filter (where ${submissions.status} = 'submitted')`,
    };
    const [t, s, l, u] = await Promise.all([
      db
        .select({ n: sql<number>`count(*)` })
        .from(tasks)
        .where(taskCond),
      subCond === undefined
        ? db.select(subCount).from(submissions)
        : db
            .select(subCount)
            .from(submissions)
            .leftJoin(tasks, eq(submissions.taskId, tasks.id))
            .where(subCond),
      db
        .select({ n: sql<number>`count(*)` })
        .from(lessons)
        .where(lessonCond),
      countStudents(ids),
    ]);
    return {
      tasks: Number(t[0]?.n ?? 0),
      submissions: Number(s[0]?.n ?? 0),
      pending: Number(s[0]?.pending ?? 0),
      lessons: Number(l[0]?.n ?? 0),
      students: Number(u[0]?.n ?? 0),
    };
  }
  const visibleTasks =
    opts.prefetched?.tasks ??
    (await listTasks({
      userId: opts.userId,
      onlyUnexpired: true,
      specialtyIds: ids,
    }));
  const ownSubmissions =
    opts.prefetched?.submissions ?? (await listSubmissions(opts.userId));
  const lessonCond = combine(
    eq(lessons.status, "active"),
    scope(lessons.specialtyId, ids)
  );
  const [l, u] = await Promise.all([
    db
      .select({ n: sql<number>`count(*)` })
      .from(lessons)
      .where(lessonCond),
    countStudents(ids?.length ? ids : undefined),
  ]);
  return {
    tasks: visibleTasks.length,
    submissions: ownSubmissions.length,
    pending: 0,
    lessons: Number(l[0]?.n ?? 0),
    students: Number(u[0]?.n ?? 0),
  };
}

export async function ensureAdmin(
  email: string,
  passwordHash: string,
  name = "Administrator"
) {
  const db = await getDb();
  if (!db) return;
  const existing = await getUserByEmail(email);
  if (existing) return;
  await db.insert(users).values({
    email: email.toLowerCase().trim(),
    passwordHash,
    name,
    role: "admin",
    loginMethod: "email",
  });
}

// ---------- İmtahanlar ----------

export async function listExams(
  opts: {
    specialtyIds?: number[];
    onlyActive?: boolean;
    limit?: number;
    offset?: number;
  } = {}
) {
  const db = await getDb();
  if (!db) return [];
  const conds = [];
  if (opts.specialtyIds !== undefined) {
    conds.push(specialtyScope(exams.specialtyId, opts.specialtyIds));
  }
  if (opts.onlyActive) conds.push(eq(exams.status, "active"));
  const q = db
    .select({
      id: exams.id,
      title: exams.title,
      description: exams.description,
      specialtyId: exams.specialtyId,
      durationMin: exams.durationMin,
      opensAt: exams.opensAt,
      closesAt: exams.closesAt,
      status: exams.status,
      passPercent: exams.passPercent,
      resultsMode: exams.resultsMode,
      resultsVisible: exams.resultsVisible,
      shuffle: exams.shuffle,
      allowedIps: exams.allowedIps,
      createdBy: exams.createdBy,
      createdAt: exams.createdAt,
      hasAccessCode: sql<boolean>`"exams"."accessCodeHash" IS NOT NULL`,
      questionCount: sql<number>`(SELECT count(*)::int FROM "exam_questions" q WHERE q."examId" = "exams"."id")`,
      maxScore: sql<number>`(SELECT coalesce(sum(q."points"), 0)::int FROM "exam_questions" q WHERE q."examId" = "exams"."id")`,
      attemptCount: sql<number>`(SELECT count(*)::int FROM "exam_attempts" a WHERE a."examId" = "exams"."id")`,
    })
    .from(exams);
  const filtered =
    conds.length === 0
      ? q
      : q.where(conds.length === 1 ? conds[0] : and(...conds));
  return filtered
    .orderBy(desc(exams.createdAt))
    .limit(opts.limit ?? DEFAULT_LIST_LIMIT)
    .offset(opts.offset ?? 0);
}

export async function getExamById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const r = await db.select().from(exams).where(eq(exams.id, id)).limit(1);
  return r[0];
}

export async function createExam(v: InsertExam) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const rows = await db.insert(exams).values(v).returning();
  return rows[0];
}

export async function updateExam(id: number, patch: Partial<InsertExam>) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.update(exams).set(patch).where(eq(exams.id, id));
}

export async function deleteExam(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.delete(exams).where(eq(exams.id, id));
}

export async function listExamQuestions(examId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(examQuestions)
    .where(eq(examQuestions.examId, examId))
    .orderBy(examQuestions.position);
}

export async function replaceExamQuestions(
  examId: number,
  questions: Omit<InsertExamQuestion, "examId" | "position">[]
) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.transaction(async tx => {
    await tx.delete(examQuestions).where(eq(examQuestions.examId, examId));
    if (questions.length) {
      await tx
        .insert(examQuestions)
        .values(questions.map((q, i) => ({ ...q, examId, position: i + 1 })));
    }
  });
}

export async function countExamAttempts(
  examId: number,
  status?: "in_progress" | "finished"
) {
  const db = await getDb();
  if (!db) return 0;
  const cond = status
    ? and(eq(examAttempts.examId, examId), eq(examAttempts.status, status))
    : eq(examAttempts.examId, examId);
  const r = await db
    .select({ n: sql<number>`count(*)` })
    .from(examAttempts)
    .where(cond);
  return Number(r[0]?.n ?? 0);
}

export async function getAttempt(examId: number, studentId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const r = await db
    .select()
    .from(examAttempts)
    .where(
      and(
        eq(examAttempts.examId, examId),
        eq(examAttempts.studentId, studentId)
      )
    )
    .limit(1);
  return r[0];
}

export async function createAttempt(v: {
  examId: number;
  studentId: number;
  deadlineAt: Date;
  questionOrder: number[];
  optionOrder: Record<string, number[]>;
  ip: string | null;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const rows = await db.insert(examAttempts).values(v).returning();
  return rows[0];
}

export async function listStudentAttempts(studentId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(examAttempts)
    .where(eq(examAttempts.studentId, studentId));
}

export async function listAttemptAnswers(attemptId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(examAnswers)
    .where(eq(examAnswers.attemptId, attemptId));
}

export async function upsertExamAnswer(
  attemptId: number,
  questionId: number,
  answer: ExamAnswerValue
) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db
    .insert(examAnswers)
    .values({ attemptId, questionId, answer })
    .onConflictDoUpdate({
      target: [examAnswers.attemptId, examAnswers.questionId],
      set: { answer, updatedAt: new Date() },
    });
}

// Cavabları qiymətləndirib cəhdi bağlayır. Yalnız hələ "in_progress" olan cəhd bağlanır
// (eyni anda iki təhvil sorğusu gəlsə ikincisi heç nə etmir).
export async function finalizeAttempt(
  attemptId: number,
  result: {
    score: number;
    graded: { questionId: number; isCorrect: boolean; points: number }[];
  }
) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.transaction(async tx => {
    const updated = await tx
      .update(examAttempts)
      .set({ status: "finished", score: result.score, submittedAt: new Date() })
      .where(
        and(
          eq(examAttempts.id, attemptId),
          eq(examAttempts.status, "in_progress")
        )
      )
      .returning({ id: examAttempts.id });
    if (!updated.length) return false;
    if (result.graded.length) {
      await tx
        .insert(examAnswers)
        .values(
          result.graded.map(g => ({
            ...g,
            attemptId,
            answer: { choices: [] },
          }))
        )
        .onConflictDoUpdate({
          target: [examAnswers.attemptId, examAnswers.questionId],
          set: {
            isCorrect: sql`excluded."isCorrect"`,
            points: sql`excluded."points"`,
          },
        });
    }
    return true;
  });
}

export async function listExamAttempts(examId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: examAttempts.id,
      examId: examAttempts.examId,
      studentId: examAttempts.studentId,
      startedAt: examAttempts.startedAt,
      deadlineAt: examAttempts.deadlineAt,
      submittedAt: examAttempts.submittedAt,
      score: examAttempts.score,
      status: examAttempts.status,
      ip: examAttempts.ip,
      questionOrder: examAttempts.questionOrder,
      optionOrder: examAttempts.optionOrder,
      studentName: users.name,
      studentUsername: users.username,
    })
    .from(examAttempts)
    .leftJoin(users, eq(examAttempts.studentId, users.id))
    .where(eq(examAttempts.examId, examId))
    .orderBy(users.name);
}

export async function listExamAnswers(examId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: examAnswers.id,
      attemptId: examAnswers.attemptId,
      questionId: examAnswers.questionId,
      answer: examAnswers.answer,
      isCorrect: examAnswers.isCorrect,
      points: examAnswers.points,
    })
    .from(examAnswers)
    .innerJoin(examAttempts, eq(examAnswers.attemptId, examAttempts.id))
    .where(eq(examAttempts.examId, examId));
}
