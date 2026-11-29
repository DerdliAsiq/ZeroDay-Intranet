import { COOKIE_NAME, SESSION_MS } from "@shared/const";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { hashPassword, signSession, verifyPassword } from "./_core/auth";
import { assertPassword } from "./_core/password";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { adminProcedure, mentorProcedure, protectedProcedure, publicProcedure, router } from "./_core/trpc";
import {
  countPendingSubmissionsByTask,
  createLesson,
  createSubmission,
  createTask,
  createUser,
  dashboardStats,
  deleteLesson,
  deleteTaskWithSubmissions,
  deleteUserCascade,
  getSubmissionById,
  getTaskById,
  getUserById,
  getUserByEmail,
  getUserByIdentifier,
  getUserByUsername,
  listPendingUsers,
  listLessons,
  listSubmissions,
  listTasks,
  listStudents,
  listUsers,
  setLessonStatus,
  setUserRole,
  setUserStatus,
  setTaskStatus,
  touchLastSignIn,
  updateSubmission,
  updateUserPassword,
} from "./db";

const MAX_FILE_BYTES = 100_000_000;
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

function isStaff(role: string) {
  return role === "admin" || role === "mentor";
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
    me: publicProcedure.query((o) => {
      if (!o.ctx.user) return null;
      const { passwordHash: _omit, ...safe } = o.ctx.user as Record<string, unknown>;
      return safe;
    }),
    register: publicProcedure
      .input(z.object({
        name: z.string().min(2),
        username: z.string().min(3).max(30),
        password: z.string().min(10),
        email: z.string().email().optional(),
      }))
      .mutation(async ({ input }) => {
        assertPassword(input.password);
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
          await createUser({
            name: input.name.trim(),
            username,
            email,
            passwordHash: await hashPassword(input.password),
            role: "student",
            status: "pending",
            loginMethod: "password",
          });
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
        if (user.status === "pending") throw new TRPCError({ code: "FORBIDDEN", message: "Hesabınız admin onayını bekliyor" });
        if (user.status === "rejected") throw new TRPCError({ code: "FORBIDDEN", message: "Hesabınız reddedildi" });
        const token = await signSession(user.id, user.sessionVersion ?? 0);
        ctx.res.cookie(COOKIE_NAME, token, { ...getSessionCookieOptions(ctx.req), maxAge: SESSION_MS });
        await touchLastSignIn(user.id);
        const { passwordHash: _omit, ...safe } = user as Record<string, unknown>;
        return safe;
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
      const rows = await listUsers(input?.limit, input?.offset);
      return rows.map((u) => {
        const { passwordHash: _omit, ...safe } = u as Record<string, unknown>;
        return safe;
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
      .input(z.object({ email: z.string().email(), name: z.string().min(1), password: z.string().min(10), username: z.string().min(3).max(30).optional(), role: z.enum(["admin", "mentor", "student"]).default("student") }))
      .mutation(async ({ input }) => {
        assertPassword(input.password);
        const email = input.email.toLowerCase().trim();
        const exists = await getUserByEmail(email);
        if (exists) throw new TRPCError({ code: "CONFLICT", message: "Bu email artıq mövcuddur" });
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
  dashboard: protectedProcedure.query(async ({ ctx }) => {
    const staff = isStaff(ctx.user.role);
    if (staff) {
      const [tasks, submissions, lessons] = await Promise.all([
        listTasks({ userId: ctx.user.id, staff }),
        listSubmissions(undefined),
        listLessons(),
      ]);
      return { stats: await dashboardStats({ userId: ctx.user.id, staff }), tasks, lessons, submissions };
    }
    const [tasks, submissions, lessons] = await Promise.all([
      listTasks({ userId: ctx.user.id, onlyUnexpired: true }),
      listSubmissions(ctx.user.id),
      listLessons(),
    ]);
    const stats = await dashboardStats({ userId: ctx.user.id, prefetched: { tasks, submissions } });
    return { stats, tasks, lessons, submissions };
  }),
  students: router({
    list: mentorProcedure.query(() => listStudents()),
  }),
  tasks: router({
    list: protectedProcedure.input(pageInput).query(({ ctx, input }) =>
      isStaff(ctx.user.role)
        ? listTasks({ userId: ctx.user.id, staff: true, limit: input?.limit, offset: input?.offset })
        : listTasks({ userId: ctx.user.id, onlyUnexpired: true, limit: input?.limit, offset: input?.offset })
    ),
    listAll: mentorProcedure.input(pageInput).query(({ input }) => listTasks({ includeArchived: true, limit: input?.limit, offset: input?.offset })),
    create: mentorProcedure
      .input(z.object({ title: z.string().min(3), description: z.string().min(3), dueAt: z.string().optional(), allowedTypes: z.array(z.string()).optional(), assigneeIds: z.array(z.number().int()).optional() }))
      .mutation(({ ctx, input }) => {
        let dueAt: Date | null = null;
        if (input.dueAt) {
          dueAt = new Date(input.dueAt);
          if (Number.isNaN(dueAt.getTime())) throw new TRPCError({ code: "BAD_REQUEST", message: "Son tarix yanlışdır" });
          if (dueAt.getTime() < Date.now()) throw new TRPCError({ code: "BAD_REQUEST", message: "Son tarix keçmişdə ola bilməz" });
        }
        return createTask({ title: input.title, description: input.description, dueAt, status: "active", allowedTypes: input.allowedTypes ?? DEFAULT_ALLOWED_TYPES, assigneeIds: input.assigneeIds?.length ? input.assigneeIds : null, createdBy: ctx.user.id });
      }),
    setStatus: mentorProcedure
      .input(z.object({ id: z.number(), status: z.enum(["active", "archived"]) }))
      .mutation(async ({ input }) => {
        await setTaskStatus(input.id, input.status);
        return { success: true } as const;
      }),
    remove: mentorProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        const pending = await countPendingSubmissionsByTask(input.id);
        if (pending > 0) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Qiymətləndirilməmiş təhvil var — əvvəlcə hamısını qiymətləndir" });
        }
        await deleteTaskWithSubmissions(input.id);
        return { success: true } as const;
      }),
  }),
  submissions: router({
    list: protectedProcedure.input(pageInput).query(({ ctx, input }) =>
      listSubmissions(isStaff(ctx.user.role) ? undefined : ctx.user.id, input?.limit, input?.offset)
    ),
    create: protectedProcedure
      .input(z.object({ taskId: z.number(), note: z.string().optional(), fileName: z.string().optional(), fileData: z.string().optional(), fileType: z.string().optional() }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "student") throw new TRPCError({ code: "FORBIDDEN", message: "Yalnız tələbələr təhvil verə bilər" });
        let fileSize: number | undefined;
        if (input.fileData) {
          const base64 = input.fileData.includes(",") ? input.fileData.split(",")[1] : input.fileData;
          fileSize = Buffer.byteLength(base64 ?? "", "base64");
          if (fileSize > MAX_FILE_BYTES) throw new TRPCError({ code: "PAYLOAD_TOO_LARGE", message: "Fayl 100MB-dan böyük ola bilməz" });
        }
        const task = await getTaskById(input.taskId);
        if (!task) throw new TRPCError({ code: "NOT_FOUND", message: "Tapşırıq tapılmadı" });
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
          if (!ext) throw new TRPCError({ code: "BAD_REQUEST", message: "Fayl uzantısı olmalıdır" });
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
      .mutation(async ({ input }) => {
        const sub = await getSubmissionById(input.id);
        if (!sub) throw new TRPCError({ code: "NOT_FOUND", message: "Təhvil tapılmadı" });
        return updateSubmission(input.id, input.feedback, input.grade);
      }),
    download: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ ctx, input }) => {
        const sub = await getSubmissionById(input.id);
        if (!sub) throw new TRPCError({ code: "NOT_FOUND", message: "Təhvil tapılmadı" });
        if (!isStaff(ctx.user.role) && sub.studentId !== ctx.user.id) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Bu faylı endirə bilməzsiniz" });
        }
        if (!sub.fileData) throw new TRPCError({ code: "NOT_FOUND", message: "Fayl artıq silinib" });
        return { fileName: sub.fileName, fileType: sub.fileType, fileData: sub.fileData };
      }),
  }),
  lessons: router({
    list: protectedProcedure.input(pageInput).query(({ input }) => listLessons(false, input?.limit, input?.offset)),
    listAll: mentorProcedure.input(pageInput).query(({ input }) => listLessons(true, input?.limit, input?.offset)),
    create: mentorProcedure
      .input(z.object({ title: z.string().min(1), instructor: z.string().min(1), track: z.string().min(1), room: z.string().optional(), startsAt: z.string(), endsAt: z.string() }))
      .mutation(({ ctx, input }) => {
        const startsAt = new Date(input.startsAt);
        const endsAt = new Date(input.endsAt);
        if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Dərs tarixi yanlışdır" });
        }
        if (endsAt.getTime() <= startsAt.getTime()) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Bitiş başlanğıcdan sonra olmalıdır" });
        }
        return createLesson({ title: input.title, instructor: input.instructor, track: input.track, room: input.room ?? null, startsAt, endsAt, status: "active", createdBy: ctx.user.id });
      }),
    setStatus: mentorProcedure
      .input(z.object({ id: z.number(), status: z.enum(["active", "archived"]) }))
      .mutation(async ({ input }) => {
        await setLessonStatus(input.id, input.status);
        return { success: true } as const;
      }),
    remove: mentorProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        await deleteLesson(input.id);
        return { success: true } as const;
      }),
  }),
});
export type AppRouter = typeof appRouter;
