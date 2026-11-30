import { COOKIE_NAME, MAX_UPLOAD_BYTES, MAX_UPLOAD_MB, SESSION_MS } from "@shared/const";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { hashPassword, signSession, verifyPassword } from "./_core/auth";
import { assertPassword } from "./_core/password";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { adminProcedure, mentorProcedure, protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { examRouter } from "./examRouter";
import { assertTaskScope, isStaff, scopeFor } from "./scope";
import {
  addUserSpecialty,
  countPendingSubmissionsByTask,
  countSpecialtyUsage,
  createLesson,
  createSpecialty,
  createSubmission,
  createTask,
  createUser,
  createUserWithSpecialties,
  deleteSpecialty,
  dashboardStats,
  deleteLesson,
  deleteTaskWithSubmissions,
  deleteUserCascade,
  getLessonById,
  getSubmissionById,
  getTaskById,
  getUserById,
  getUserByEmail,
  getUserByIdentifier,
  getUserByUsername,
  listPendingUsers,
  listAllUserSpecialties,
  listLessons,
  listSpecialties,
  listSubmissions,
  listTasks,
  listStudents,
  listUsers,
  setLessonStatus,
  setUserRole,
  renameSpecialty,
  setUserSpecialties,
  setUserStatus,
  setTaskStatus,
  touchLastSignIn,
  getUserSpecialtyIds,
  updateSubmission,
  updateUserPassword,
} from "./db";

const MAX_FILE_BYTES = MAX_UPLOAD_BYTES;
const DEFAULT_ALLOWED_TYPES = ["pdf", "docx", "zip", "txt", "md", "png", "jpg"];
const FORBIDDEN_EXTENSIONS = ["exe", "msi", "bat", "cmd", "sh", "com", "scr", "ps1", "vbs", "reg", "dll", "sys"];
const USERNAME_RE = /^[a-z0-9_.'-]{3,30}$/;
const pageInput = z.object({
  limit: z.number().int().min(1).max(1000).optional(),
  offset: z.number().int().min(0).optional(),
}).optional();

function fileExtension(name: string): string {
  const i = name.lastIndexOf(".");
  return i === -1 ? "" : name.slice(i + 1).toLowerCase();
}

function hasForbiddenExtension(name: string): boolean {
  return name
    .split(/[.\/\\]/)
    .slice(1)
    .some((part) => FORBIDDEN_EXTENSIONS.includes(part.toLowerCase()));
}

async function requireUser(id: number) {
  const user = await getUserById(id);
  if (!user) throw new TRPCError({ code: "NOT_FOUND", message: "İstifadəçi tapılmadı" });
  return user;
}

function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } } | null;
  return err?.code === "23505" || err?.cause?.code === "23505";
}

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(async (o) => {
      if (!o.ctx.user) return null;
      const { passwordHash: _omit, ...safe } = o.ctx.user as Record<string, unknown>;
      return { ...safe, specialtyIds: await getUserSpecialtyIds(o.ctx.user.id) };
    }),
    register: publicProcedure
      .input(z.object({
        name: z.string().min(2),
        username: z.string().min(3).max(30),
        password: z.string().min(10),
        email: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().email().optional()),
        specialtyIds: z.array(z.number().int().positive()).max(100).optional(),
      }))
      .mutation(async ({ input }) => {
        assertPassword(input.password);
        const specialtyIds = Array.from(new Set(input.specialtyIds ?? []));
        // Sistemdə ixtisas varsa, qeydiyyatda ən azı biri seçilməlidir.
        if (specialtyIds.length === 0 && (await listSpecialties()).length > 0) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Ən azı bir ixtisas seçin" });
        }
        const username = input.username.trim().toLowerCase();
        if (!USERNAME_RE.test(username)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "İstifadəçi adı 3-30 simvol olmalıdır (a-z, 0-9, _ . ' -)" });
        }
        if (await getUserByUsername(username)) {
          throw new TRPCError({ code: "CONFLICT", message: "Bu istifadəçi adı artıq mövcuddur" });
        }
        const email = input.email?.toLowerCase().trim() || null;
        if (email && (await getUserByEmail(email))) {
          throw new TRPCError({ code: "CONFLICT", message: "Bu email artıq mövcuddur" });
        }
        try {
          const created = await createUserWithSpecialties({
            name: input.name.trim(),
            username,
            email,
            passwordHash: await hashPassword(input.password),
            role: "student",
            status: "pending",
            loginMethod: "password",
          }, specialtyIds);
          if (created === "not_found") throw new TRPCError({ code: "BAD_REQUEST", message: "Seçilən ixtisas tapılmadı" });
        } catch (e) {
          if (isUniqueViolation(e)) throw new TRPCError({ code: "CONFLICT", message: "Bu istifadəçi adı və ya email artıq mövcuddur" });
          throw e;
        }
        return { success: true } as const;
      }),
    login: publicProcedure
      .input(z.object({ identifier: z.string().min(1).optional(), email: z.string().email().optional(), password: z.string().min(1) }))
      .mutation(async ({ ctx, input }) => {
        const identifier = input.identifier ?? input.email;
        if (!identifier) throw new TRPCError({ code: "BAD_REQUEST", message: "Email və ya istifadəçi adı daxil edin" });
        const user = await getUserByIdentifier(identifier);
        if (!user?.passwordHash) throw new TRPCError({ code: "UNAUTHORIZED", message: "Email, istifadəçi adı və ya şifrə yanlışdır" });
        const ok = await verifyPassword(input.password, user.passwordHash);
        if (!ok) throw new TRPCError({ code: "UNAUTHORIZED", message: "Email, istifadəçi adı və ya şifrə yanlışdır" });
        if (user.status === "pending") throw new TRPCError({ code: "FORBIDDEN", message: "Hesabınız administratorun təsdiqini gözləyir" });
        if (user.status === "rejected") throw new TRPCError({ code: "FORBIDDEN", message: "Hesabınız rədd edildi" });
        const token = await signSession(user.id, user.sessionVersion ?? 0);
        ctx.res.cookie(COOKIE_NAME, token, { ...getSessionCookieOptions(ctx.req), maxAge: SESSION_MS });
        await touchLastSignIn(user.id);
        const { passwordHash: _omit, ...safe } = user as Record<string, unknown>;
        return { ...safe, specialtyIds: await getUserSpecialtyIds(user.id) };
      }),
    logout: publicProcedure.mutation(({ ctx }) => {
      ctx.res.clearCookie(COOKIE_NAME, { ...getSessionCookieOptions(ctx.req), maxAge: -1 });
      return { success: true } as const;
    }),
    changePassword: protectedProcedure
      .input(z.object({ current: z.string().min(1), next: z.string().min(10) }))
      .mutation(async ({ ctx, input }) => {
        assertPassword(input.next);
        const full = await getUserById(ctx.user.id);
        if (!full?.passwordHash) throw new TRPCError({ code: "BAD_REQUEST", message: "Şifrə təyin edilməyib" });
        const ok = await verifyPassword(input.current, full.passwordHash);
        if (!ok) throw new TRPCError({ code: "UNAUTHORIZED", message: "Hazırkı şifrə yanlışdır" });
        await updateUserPassword(ctx.user.id, await hashPassword(input.next));
        return { success: true } as const;
      }),
  }),
  admin: router({
    users: adminProcedure.input(pageInput).query(async ({ input }) => {
      const [rows, assignments] = await Promise.all([listUsers(input?.limit, input?.offset), listAllUserSpecialties()]);
      return rows.map((u) => {
        const { passwordHash: _omit, ...safe } = u as Record<string, unknown>;
        return {
          ...safe,
          specialtyIds: assignments.filter((a) => a.userId === u.id).map((a) => a.specialtyId),
        };
      });
    }),
    pending: adminProcedure.input(pageInput).query(async ({ input }) => {
      const rows = await listPendingUsers(input?.limit, input?.offset);
      return rows.map((u) => {
        const { passwordHash: _omit, ...safe } = u as Record<string, unknown>;
        return safe;
      });
    }),
    approve: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
      await requireUser(input.id);
      await setUserStatus(input.id, "approved");
      return { success: true } as const;
    }),
    reject: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
      await requireUser(input.id);
      await setUserStatus(input.id, "rejected");
      return { success: true } as const;
    }),
    createUser: adminProcedure
      .input(z.object({
        email: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().email().nullable().optional()),
        name: z.string().min(1),
        password: z.string().min(10),
        username: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().min(3).max(30).optional()),
        role: z.enum(["admin", "mentor", "student"]).default("student"),
      }))
      .mutation(async ({ input }) => {
        assertPassword(input.password);
        const email = input.email?.toLowerCase().trim() || null;
        if (email && (await getUserByEmail(email))) throw new TRPCError({ code: "CONFLICT", message: "Bu email artıq mövcuddur" });
        let username: string | null = null;
        if (input.username) {
          username = input.username.trim().toLowerCase();
          if (!USERNAME_RE.test(username)) throw new TRPCError({ code: "BAD_REQUEST", message: "İstifadəçi adı 3-30 simvol olmalıdır (a-z, 0-9, _ . ' -)" });
          if (await getUserByUsername(username)) throw new TRPCError({ code: "CONFLICT", message: "Bu istifadəçi adı artıq mövcuddur" });
        }
        let row;
        try {
          row = await createUser({
            email,
            username,
            name: input.name,
            passwordHash: await hashPassword(input.password),
            role: input.role,
            status: "approved",
            loginMethod: "password",
          });
        } catch (e) {
          if (isUniqueViolation(e)) throw new TRPCError({ code: "CONFLICT", message: "Bu istifadəçi adı və ya email artıq mövcuddur" });
          throw e;
        }
        const { passwordHash: _omit, ...safe } = row as Record<string, unknown>;
        return safe;
      }),
    resetPassword: adminProcedure
      .input(z.object({ id: z.number(), password: z.string().min(10) }))
      .mutation(async ({ input }) => {
        assertPassword(input.password);
        await requireUser(input.id);
        await updateUserPassword(input.id, await hashPassword(input.password));
        return { success: true } as const;
      }),
    deleteUser: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
      if (input.id === ctx.user.id) throw new TRPCError({ code: "BAD_REQUEST", message: "Öz hesabınızı silə bilməzsiniz" });
      await requireUser(input.id);
      await deleteUserCascade(input.id);
      return { success: true } as const;
    }),
    setRole: adminProcedure
      .input(z.object({ id: z.number(), role: z.enum(["admin", "mentor", "student"]) }))
      .mutation(async ({ ctx, input }) => {
        if (input.id === ctx.user.id) throw new TRPCError({ code: "BAD_REQUEST", message: "Öz rolunuzu dəyişə bilməzsiniz" });
        await requireUser(input.id);
        await setUserRole(input.id, input.role);
        return { success: true } as const;
      }),
  }),
  specialties: router({
    list: adminProcedure.query(() => listSpecialties()),
    // Qeydiyyat forması üçün (giriş tələb etmir): yalnız id və ad.
    publicList: publicProcedure.query(async () =>
      (await listSpecialties()).map((s) => ({ id: s.id, name: s.name }))
    ),
    // Tələbənin seçim ekranı üçün: yalnız id və ad, öz ixtisasları.
    available: protectedProcedure.query(async ({ ctx }) => {
      const [all, mine] = await Promise.all([listSpecialties(), getUserSpecialtyIds(ctx.user.id)]);
      return {
        specialties: all.map((s) => ({ id: s.id, name: s.name })),
        mine,
        canJoin: ctx.user.role === "student",
      };
    }),
    // Tələbə ixtisasa özü qoşulur; çıxış endpoint-i qəsdən yoxdur — silməni yalnız admin edir.
    join: protectedProcedure
      .input(z.object({ specialtyId: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "student") {
          throw new TRPCError({ code: "FORBIDDEN", message: "İxtisası yalnız tələbələr özü seçə bilər" });
        }
        const result = await addUserSpecialty(ctx.user.id, input.specialtyId);
        if (result === "not_found") throw new TRPCError({ code: "NOT_FOUND", message: "İxtisas tapılmadı" });
        return { success: true, alreadyJoined: result === "exists" } as const;
      }),
    assignments: adminProcedure.query(() => listAllUserSpecialties()),
    create: adminProcedure
      .input(z.object({ name: z.string().min(1).max(120) }))
      .mutation(async ({ input }) => {
        try {
          return await createSpecialty(input.name);
        } catch (e) {
          if (isUniqueViolation(e)) throw new TRPCError({ code: "CONFLICT", message: "Bu ixtisas artıq mövcuddur" });
          throw e;
        }
      }),
    rename: adminProcedure
      .input(z.object({ id: z.number(), name: z.string().min(1).max(120) }))
      .mutation(async ({ input }) => {
        try {
          await renameSpecialty(input.id, input.name);
          return { success: true } as const;
        } catch (e) {
          if (isUniqueViolation(e)) throw new TRPCError({ code: "CONFLICT", message: "Bu ixtisas artıq mövcuddur" });
          throw e;
        }
      }),
    remove: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
      if (await countSpecialtyUsage(input.id) > 0) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Bu ixtisasa bağlı istifadəçi, tapşırıq və ya dərs var" });
      }
      await deleteSpecialty(input.id);
      return { success: true } as const;
    }),
    setForUser: adminProcedure
      .input(z.object({ userId: z.number(), specialtyIds: z.array(z.number().int()) }))
      .mutation(async ({ input }) => {
        await requireUser(input.userId);
        await setUserSpecialties(input.userId, input.specialtyIds);
        return { success: true } as const;
      }),
  }),
  dashboard: protectedProcedure.query(async ({ ctx }) => {
    const staff = isStaff(ctx.user.role);
    const specialtyIds = await scopeFor(ctx.user);
    if (staff) {
      const [tasks, submissions, lessons] = await Promise.all([
        listTasks({ userId: ctx.user.id, staff, specialtyIds }),
        listSubmissions(undefined, undefined, undefined, specialtyIds),
        listLessons(false, undefined, undefined, specialtyIds),
      ]);
      return { stats: await dashboardStats({ userId: ctx.user.id, staff, specialtyIds }), tasks, lessons, submissions };
    }
    const studentSpecialties = (await getUserSpecialtyIds(ctx.user.id)) ?? [];
    const [tasks, submissions, lessons] = await Promise.all([
      listTasks({ userId: ctx.user.id, onlyUnexpired: true, specialtyIds: studentSpecialties }),
      listSubmissions(ctx.user.id),
      listLessons(false, undefined, undefined, studentSpecialties),
    ]);
    const stats = await dashboardStats({ userId: ctx.user.id, specialtyIds: studentSpecialties, prefetched: { tasks, submissions } });
    return { stats, tasks, lessons, submissions };
  }),
  students: router({
    list: mentorProcedure.query(async ({ ctx }) => listStudents(await scopeFor(ctx.user))),
  }),
  tasks: router({
    list: protectedProcedure.input(pageInput).query(async ({ ctx, input }) => {
      const specialtyIds = await scopeFor(ctx.user);
      return isStaff(ctx.user.role)
        ? listTasks({ userId: ctx.user.id, staff: true, specialtyIds, limit: input?.limit, offset: input?.offset })
        : listTasks({ userId: ctx.user.id, onlyUnexpired: true, specialtyIds: specialtyIds ?? [], limit: input?.limit, offset: input?.offset });
    }),
    listAll: mentorProcedure.input(pageInput).query(async ({ ctx, input }) =>
      listTasks({ includeArchived: true, specialtyIds: await scopeFor(ctx.user), limit: input?.limit, offset: input?.offset })
    ),
    create: mentorProcedure
      .input(z.object({ title: z.string().min(3), description: z.string().min(3), dueAt: z.string().optional(), allowedTypes: z.array(z.string()).optional(), assigneeIds: z.array(z.number().int()).optional(), specialtyId: z.number().int().nullable().optional() }))
      .mutation(async ({ ctx, input }) => {
        let dueAt: Date | null = null;
        if (input.dueAt) {
          dueAt = new Date(input.dueAt);
          if (Number.isNaN(dueAt.getTime())) throw new TRPCError({ code: "BAD_REQUEST", message: "Son tarix yanlışdır" });
          if (dueAt.getTime() < Date.now()) throw new TRPCError({ code: "BAD_REQUEST", message: "Son tarix keçmişdə ola bilməz" });
        }
        const ids = await getUserSpecialtyIds(ctx.user.id);
        let specialtyId: number | null = null;
        if (ctx.user.role === "admin") {
          specialtyId = input.specialtyId ?? null;
        } else {
          if (ids.length === 0) throw new TRPCError({ code: "FORBIDDEN", message: "Sizə ixtisas təyin edilməyib" });
          specialtyId = input.specialtyId && ids.includes(input.specialtyId) ? input.specialtyId : ids[0];
        }
        return createTask({ title: input.title, description: input.description, dueAt, specialtyId, status: "active", allowedTypes: input.allowedTypes ?? DEFAULT_ALLOWED_TYPES, assigneeIds: input.assigneeIds?.length ? input.assigneeIds : null, createdBy: ctx.user.id });
      }),
    setStatus: mentorProcedure
      .input(z.object({ id: z.number(), status: z.enum(["active", "archived"]) }))
      .mutation(async ({ ctx, input }) => {
        const task = await getTaskById(input.id);
        if (!task) throw new TRPCError({ code: "NOT_FOUND", message: "Tapşırıq tapılmadı" });
        await assertTaskScope(ctx.user, task.specialtyId);
        await setTaskStatus(input.id, input.status);
        return { success: true } as const;
      }),
    remove: mentorProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        const task = await getTaskById(input.id);
        if (!task) throw new TRPCError({ code: "NOT_FOUND", message: "Tapşırıq tapılmadı" });
        await assertTaskScope(ctx.user, task.specialtyId);
        const pending = await countPendingSubmissionsByTask(input.id);
        if (pending > 0) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Qiymətləndirilməmiş təhvil var — əvvəlcə hamısını qiymətləndirin" });
        }
        await deleteTaskWithSubmissions(input.id);
        return { success: true } as const;
      }),
  }),
  submissions: router({
    list: protectedProcedure.input(pageInput).query(async ({ ctx, input }) =>
      isStaff(ctx.user.role)
        ? listSubmissions(undefined, input?.limit, input?.offset, await scopeFor(ctx.user))
        : listSubmissions(ctx.user.id, input?.limit, input?.offset)
    ),
    create: protectedProcedure
      .input(z.object({ taskId: z.number(), note: z.string().optional(), fileName: z.string().optional(), fileData: z.string().optional(), fileType: z.string().optional() }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "student") throw new TRPCError({ code: "FORBIDDEN", message: "Yalnız tələbələr təhvil verə bilər" });
        let fileSize: number | undefined;
        if (input.fileData) {
          const base64 = input.fileData.includes(",") ? input.fileData.split(",")[1] : input.fileData;
          fileSize = Buffer.byteLength(base64 ?? "", "base64");
          if (fileSize > MAX_FILE_BYTES) throw new TRPCError({ code: "PAYLOAD_TOO_LARGE", message: `Fayl ${MAX_UPLOAD_MB}MB-dan böyük ola bilməz` });
        }
        const task = await getTaskById(input.taskId);
        if (!task) throw new TRPCError({ code: "NOT_FOUND", message: "Tapşırıq tapılmadı" });
        if (task.specialtyId !== null) {
          const mine = await getUserSpecialtyIds(ctx.user.id);
          if (!mine.includes(task.specialtyId)) {
            throw new TRPCError({ code: "FORBIDDEN", message: "Bu tapşırıq sizin ixtisasınıza aid deyil" });
          }
        }
        if (task.status !== "active") {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Tapşırıq arxivdədir — təhvil bağlıdır" });
        }
        if (task.dueAt && new Date(task.dueAt).getTime() < Date.now()) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Son tarix keçib — təhvil bağlıdır" });
        }
        if (task.assigneeIds?.length && !task.assigneeIds.includes(ctx.user.id)) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Bu tapşırıq sizə təyin edilməyib" });
        }
        const existing = await listSubmissions(ctx.user.id);
        if (existing.some((s) => s.taskId === input.taskId)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Artıq təhvil vermisiniz" });
        }
        if (input.fileData) {
          const ext = fileExtension(input.fileName ?? "");
          if (!ext) throw new TRPCError({ code: "BAD_REQUEST", message: "Faylın genişlənməsi olmalıdır (məs. .pdf)" });
          if (FORBIDDEN_EXTENSIONS.includes(ext) || hasForbiddenExtension(input.fileName ?? "")) {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Bu fayl tipi qadağandır" });
          }
          const allowed = (task.allowedTypes ?? DEFAULT_ALLOWED_TYPES).map((t) => t.toLowerCase());
          if (allowed.length > 0 && !allowed.includes(ext)) {
            throw new TRPCError({ code: "BAD_REQUEST", message: `İcazəli formatlar: ${allowed.join(", ").toUpperCase()}` });
          }
        }
        try {
          return await createSubmission({
            taskId: input.taskId,
            studentId: ctx.user.id,
            note: input.note ?? null,
            fileName: input.fileName ?? null,
            fileUrl: null,
            fileData: input.fileData ?? null,
            fileType: input.fileType ?? null,
            fileSize: fileSize ?? null,
            status: "submitted",
          });
        } catch (e) {
          if (isUniqueViolation(e)) {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Artıq təhvil vermisiniz" });
          }
          throw e;
        }
      }),
    review: mentorProcedure
      .input(z.object({ id: z.number(), feedback: z.string().optional(), grade: z.number().int().min(0).max(10) }))
      .mutation(async ({ ctx, input }) => {
        const sub = await getSubmissionById(input.id);
        if (!sub) throw new TRPCError({ code: "NOT_FOUND", message: "Təhvil tapılmadı" });
        const task = await getTaskById(sub.taskId);
        await assertTaskScope(ctx.user, task?.specialtyId ?? null);
        return updateSubmission(input.id, input.feedback, input.grade);
      }),
    download: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ ctx, input }) => {
        const sub = await getSubmissionById(input.id);
        if (!sub) throw new TRPCError({ code: "NOT_FOUND", message: "Təhvil tapılmadı" });
        if (!isStaff(ctx.user.role) && sub.studentId !== ctx.user.id) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Bu faylı yükləyə bilməzsiniz" });
        }
        if (isStaff(ctx.user.role)) {
          const task = await getTaskById(sub.taskId);
          await assertTaskScope(ctx.user, task?.specialtyId ?? null);
        }
        if (!sub.fileData) throw new TRPCError({ code: "NOT_FOUND", message: "Fayl artıq silinib" });
        return { fileName: sub.fileName, fileType: sub.fileType, fileData: sub.fileData };
      }),
  }),
  exams: examRouter,
  lessons: router({
    list: protectedProcedure.input(pageInput).query(async ({ ctx, input }) =>
      listLessons(false, input?.limit, input?.offset, await scopeFor(ctx.user))
    ),
    listAll: mentorProcedure.input(pageInput).query(async ({ ctx, input }) =>
      listLessons(true, input?.limit, input?.offset, await scopeFor(ctx.user))
    ),
    create: mentorProcedure
      .input(z.object({ title: z.string().min(1), instructor: z.string().min(1), track: z.string().min(1), room: z.string().optional(), startsAt: z.string(), endsAt: z.string(), specialtyId: z.number().int().nullable().optional() }))
      .mutation(async ({ ctx, input }) => {
        const startsAt = new Date(input.startsAt);
        const endsAt = new Date(input.endsAt);
        if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Dərs tarixi yanlışdır" });
        }
        if (endsAt.getTime() <= startsAt.getTime()) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Bitmə vaxtı başlanğıcdan sonra olmalıdır" });
        }
        const ids = await getUserSpecialtyIds(ctx.user.id);
        let specialtyId: number | null = null;
        if (ctx.user.role === "admin") {
          specialtyId = input.specialtyId ?? null;
        } else {
          if (ids.length === 0) throw new TRPCError({ code: "FORBIDDEN", message: "Sizə ixtisas təyin edilməyib" });
          specialtyId = input.specialtyId && ids.includes(input.specialtyId) ? input.specialtyId : ids[0];
        }
        return createLesson({ title: input.title, instructor: input.instructor, track: input.track, room: input.room ?? null, startsAt, endsAt, specialtyId, status: "active", createdBy: ctx.user.id });
      }),
    setStatus: mentorProcedure
      .input(z.object({ id: z.number(), status: z.enum(["active", "archived"]) }))
      .mutation(async ({ ctx, input }) => {
        const lesson = await getLessonById(input.id);
        if (!lesson) throw new TRPCError({ code: "NOT_FOUND", message: "Dərs tapılmadı" });
        await assertTaskScope(ctx.user, lesson.specialtyId);
        await setLessonStatus(input.id, input.status);
        return { success: true } as const;
      }),
    remove: mentorProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        const lesson = await getLessonById(input.id);
        if (!lesson) throw new TRPCError({ code: "NOT_FOUND", message: "Dərs tapılmadı" });
        await assertTaskScope(ctx.user, lesson.specialtyId);
        await deleteLesson(input.id);
        return { success: true } as const;
      }),
  }),
});
export type AppRouter = typeof appRouter;
