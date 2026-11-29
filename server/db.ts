import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  InsertLesson, InsertSubmission, InsertTask, InsertUser,
  lessons, specialties, submissions, tasks, userSpecialties, users,
} from "../drizzle/schema";

export type AccountStatus = "pending" | "approved" | "rejected";

const DEFAULT_LIST_LIMIT = 200;

let _db: ReturnType<typeof drizzle> | null = null;
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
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
  const rows = await db.insert(specialties).values({ name: name.trim() }).returning();
  return rows[0];
}

export async function renameSpecialty(id: number, name: string) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.update(specialties).set({ name: name.trim() }).where(eq(specialties.id, id));
}

export async function countSpecialtyUsage(id: number) {
  const db = await getDb();
  if (!db) return 0;
  const [t, l, u] = await Promise.all([
    db.select({ n: sql<number>`count(*)` }).from(tasks).where(eq(tasks.specialtyId, id)),
    db.select({ n: sql<number>`count(*)` }).from(lessons).where(eq(lessons.specialtyId, id)),
    db.select({ n: sql<number>`count(*)` }).from(userSpecialties).where(eq(userSpecialties.specialtyId, id)),
  ]);
  return Number(t[0]?.n ?? 0) + Number(l[0]?.n ?? 0) + Number(u[0]?.n ?? 0);
}

export async function deleteSpecialty(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.delete(specialties).where(eq(specialties.id, id));
}

export async function getUserSpecialtyIds(userId: number): Promise<number[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({ specialtyId: userSpecialties.specialtyId })
    .from(userSpecialties)
    .where(eq(userSpecialties.userId, userId));
  return rows.map((r) => r.specialtyId);
}

export async function listAllUserSpecialties() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({ userId: userSpecialties.userId, specialtyId: userSpecialties.specialtyId, name: specialties.name })
    .from(userSpecialties)
    .leftJoin(specialties, eq(userSpecialties.specialtyId, specialties.id));
}

export async function setUserSpecialties(userId: number, specialtyIds: number[]) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.transaction(async (tx) => {
    await tx.delete(userSpecialties).where(eq(userSpecialties.userId, userId));
    const unique = Array.from(new Set(specialtyIds));
    if (unique.length) {
      await tx.insert(userSpecialties).values(unique.map((specialtyId) => ({ userId, specialtyId })));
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
  const r = await db.select().from(users).where(eq(users.email, email.toLowerCase().trim())).limit(1);
  return r[0];
}

export async function getUserByUsername(username: string) {
  const db = await getDb();
  if (!db) return undefined;
  const r = await db.select().from(users).where(eq(users.username, username.toLowerCase().trim())).limit(1);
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
  return db.select().from(users).orderBy(desc(users.createdAt)).limit(limit).offset(offset);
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
    .set({ status, updatedAt: new Date(), sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(eq(users.id, id));
}

export async function setUserRole(id: number, role: "admin" | "mentor" | "student") {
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
  const where = specialtyIds === undefined
    ? eq(users.role, "student")
    : and(eq(users.role, "student"), inArray(userSpecialties.specialtyId, specialtyIds));
  return base.where(where).orderBy(users.name).groupBy(users.id, users.name, users.email);
}

export async function updateUserPassword(id: number, passwordHash: string) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db
    .update(users)
    .set({ passwordHash, sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(eq(users.id, id));
}

export async function touchLastSignIn(id: number) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ lastSignedIn: new Date() }).where(eq(users.id, id));
}

export async function deleteUserCascade(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.transaction(async (tx) => {
    await tx.delete(submissions).where(eq(submissions.studentId, id));
    const owned = await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.createdBy, id));
    for (const t of owned) {
      await tx.delete(submissions).where(eq(submissions.taskId, t.id));
    }
    if (owned.length) await tx.delete(tasks).where(eq(tasks.createdBy, id));
    await tx.delete(lessons).where(eq(lessons.createdBy, id));
    const assigned = await tx.select().from(tasks).where(sql`${id} = ANY("tasks"."assigneeIds")`);
    for (const t of assigned) {
      await tx
        .update(tasks)
        .set({ assigneeIds: (t.assigneeIds ?? []).filter((x) => x !== id) })
        .where(eq(tasks.id, t.id));
    }
    await tx.delete(users).where(eq(users.id, id));
  });
}

export async function listTasks(
  opts: { includeArchived?: boolean; userId?: number; staff?: boolean; onlyUnexpired?: boolean; limit?: number; offset?: number; specialtyIds?: number[] } = {}
) {
  const db = await getDb();
  if (!db) return [];
  const limit = opts.limit ?? DEFAULT_LIST_LIMIT;
  const conds = [];
  if (opts.specialtyIds !== undefined) {
    conds.push(
      opts.specialtyIds.length
        ? sql`("tasks"."specialtyId" IS NULL OR "tasks"."specialtyId" = ANY(${opts.specialtyIds}))`
        : sql`1 = 0`
    );
  }
  if (!opts.includeArchived) conds.push(eq(tasks.status, "active"));
  if (opts.onlyUnexpired) conds.push(sql`("tasks"."dueAt" IS NULL OR "tasks"."dueAt" >= now())`);
  if (!opts.staff && opts.userId !== undefined) {
    conds.push(
      sql`("tasks"."assigneeIds" IS NULL OR cardinality("tasks"."assigneeIds") = 0 OR ${opts.userId} = ANY("tasks"."assigneeIds"))`
    );
  }
  const offset = opts.offset ?? 0;
  if (conds.length === 0) return db.select().from(tasks).orderBy(desc(tasks.createdAt)).limit(limit).offset(offset);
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
    .where(and(eq(submissions.taskId, taskId), ne(submissions.status, "reviewed")));
  return Number(r[0]?.n ?? 0);
}

export async function deleteTaskWithSubmissions(taskId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.transaction(async (tx) => {
    await tx.delete(submissions).where(eq(submissions.taskId, taskId));
    await tx.delete(tasks).where(eq(tasks.id, taskId));
  });
}

export async function getSubmissionById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const r = await db.select().from(submissions).where(eq(submissions.id, id)).limit(1);
  return r[0];
}

export async function listSubmissions(studentId?: number, limit = DEFAULT_LIST_LIMIT, offset = 0, specialtyIds?: number[]) {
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
  if (studentId) return base.where(eq(submissions.studentId, studentId)).orderBy(desc(submissions.submittedAt)).limit(limit).offset(offset);
  if (specialtyIds !== undefined) {
    const cond = specialtyIds.length
      ? sql`("tasks"."specialtyId" IS NULL OR "tasks"."specialtyId" = ANY(${specialtyIds}))`
      : sql`1 = 0`;
    return base.where(cond).orderBy(desc(submissions.submittedAt)).limit(limit).offset(offset);
  }
  return base.orderBy(desc(submissions.submittedAt)).limit(limit).offset(offset);
}

export async function createSubmission(v: InsertSubmission) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.insert(submissions).values(v);
}

export async function listLessons(includeArchived = false, limit = DEFAULT_LIST_LIMIT, offset = 0, specialtyIds?: number[]) {
  const db = await getDb();
  if (!db) return [];
  const conds = [];
  if (!includeArchived) conds.push(eq(lessons.status, "active"));
  if (specialtyIds !== undefined) {
    conds.push(
      specialtyIds.length
        ? sql`("lessons"."specialtyId" IS NULL OR "lessons"."specialtyId" = ANY(${specialtyIds}))`
        : sql`1 = 0`
    );
  }
  if (conds.length === 0) return db.select().from(lessons).orderBy(lessons.startsAt).limit(limit).offset(offset);
  return db
    .select()
    .from(lessons)
    .where(conds.length === 1 ? conds[0] : and(...conds))
    .orderBy(lessons.startsAt)
    .limit(limit)
    .offset(offset);
}

export async function getLessonById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const r = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1);
  return r[0];
}

export async function setLessonStatus(id: number, status: "active" | "archived") {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.update(lessons).set({ status }).where(eq(lessons.id, id));
}

export async function deleteLesson(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.delete(lessons).where(eq(lessons.id, id));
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

export async function updateSubmission(id: number, feedback: string | undefined, grade: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db
    .update(submissions)
    .set({ status: "reviewed", feedback: feedback ?? null, grade, fileData: null, fileSize: null, reviewedAt: new Date() })
    .where(eq(submissions.id, id));
}

export async function dashboardStats(
  opts: { userId?: number; staff?: boolean; specialtyIds?: number[]; prefetched?: { tasks?: { id: number }[]; submissions?: { taskId: number }[] } } = {}
) {
  const db = await getDb();
  if (!db) return { tasks: 0, submissions: 0, lessons: 0, students: 0 };

  const scope = (column: string, ids?: number[]) => {
    if (ids === undefined) return undefined;
    if (ids.length === 0) return sql`1 = 0`;
    return sql`(${sql.raw(column)} IS NULL OR ${sql.raw(column)} = ANY(${ids}))`;
  };
  const combine = (base: ReturnType<typeof eq>, extra?: ReturnType<typeof sql>) =>
    extra === undefined ? base : and(base, extra);

  const ids = opts.specialtyIds;
  if (opts.staff || opts.userId === undefined) {
    const taskCond = combine(eq(tasks.status, "active"), scope('"tasks"."specialtyId"', ids));
    const subCond = scope('"tasks"."specialtyId"', ids);
    const lessonCond = combine(eq(lessons.status, "active"), scope('"lessons"."specialtyId"', ids));
    const [t, s, l, u] = await Promise.all([
      db.select({ n: sql<number>`count(*)` }).from(tasks).where(taskCond),
      subCond === undefined
        ? db.select({ n: sql<number>`count(*)` }).from(submissions)
        : db.select({ n: sql<number>`count(*)` }).from(submissions).leftJoin(tasks, eq(submissions.taskId, tasks.id)).where(subCond),
      db.select({ n: sql<number>`count(*)` }).from(lessons).where(lessonCond),
      ids === undefined
        ? db.select({ n: sql<number>`count(*)` }).from(users).where(eq(users.role, "student"))
        : ids.length === 0
          ? db.select({ n: sql<number>`count(*)` }).from(users).where(sql`1 = 0`)
          : db.select({ n: sql<number>`count(*)` }).from(users).leftJoin(userSpecialties, eq(userSpecialties.userId, users.id))
              .where(and(eq(users.role, "student"), inArray(userSpecialties.specialtyId, ids))),
    ]);
    return { tasks: Number(t[0]?.n ?? 0), submissions: Number(s[0]?.n ?? 0), lessons: Number(l[0]?.n ?? 0), students: Number(u[0]?.n ?? 0) };
  }
  const visibleTasks = opts.prefetched?.tasks ?? (await listTasks({ userId: opts.userId, onlyUnexpired: true, specialtyIds: ids }));
  const ownSubmissions = opts.prefetched?.submissions ?? (await listSubmissions(opts.userId));
  const lessonCond = combine(eq(lessons.status, "active"), scope('"lessons"."specialtyId"', ids));
  const [l, u] = await Promise.all([
    db.select({ n: sql<number>`count(*)` }).from(lessons).where(lessonCond),
    ids === undefined || ids.length === 0
      ? db.select({ n: sql<number>`count(*)` }).from(users).where(eq(users.role, "student"))
      : db.select({ n: sql<number>`count(*)` }).from(users).leftJoin(userSpecialties, eq(userSpecialties.userId, users.id))
          .where(and(eq(users.role, "student"), inArray(userSpecialties.specialtyId, ids))),
  ]);
  return { tasks: visibleTasks.length, submissions: ownSubmissions.length, lessons: Number(l[0]?.n ?? 0), students: Number(u[0]?.n ?? 0) };
}

export async function ensureAdmin(email: string, passwordHash: string, name = "Administrator") {
  const db = await getDb();
  if (!db) return;
  const existing = await getUserByEmail(email);
  if (existing) return;
  await db.insert(users).values({ email: email.toLowerCase().trim(), passwordHash, name, role: "admin", loginMethod: "email" });
}
