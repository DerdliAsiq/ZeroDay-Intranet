import {
  COOKIE_NAME,
  DEFAULT_ALLOWED_TYPES,
  FILE_TYPE_PRESETS,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_MB,
  SESSION_MS,
} from "@shared/const";
import {
  BADGE_COLORS,
  BADGE_SHAPES,
  MAX_BADGE_TYPES,
  type BadgeColor,
} from "@shared/badges";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { hashPassword, signSession, verifyPassword } from "./_core/auth";
import { parseBadgePng } from "./badgeImage";
import { checkFileData } from "./fileData";
import { assertPassword } from "./_core/password";
import { isUniqueViolation } from "./pgError";
import { getSessionCookieOptions } from "./_core/cookies";
import {
  adminProcedure,
  mentorProcedure,
  protectedProcedure,
  publicProcedure,
  router,
} from "./_core/trpc";
import { examRouter } from "./examRouter";
import {
  assertCanModify,
  assertSpecialtyScope,
  canSeeStudentWork,
  isStaff,
  resolveCreateSpecialty,
  scopeFor,
} from "./scope";
import {
  addUserSpecialty,
  approveResource,
  countBadges,
  countPendingResources,
  createBadge,
  createBadgeAward,
  deleteBadge,
  deleteBadgeAward,
  getBadgeAwardById,
  getBadgeById,
  listBadges,
  listStudentBadges,
  setBadgeImage,
  createResource,
  deleteResource,
  getResourceById,
  listAuditLog,
  listResources,
  bumpSessionVersion,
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
  listAttendanceForStudent,
  listLessonAttendance,
  listPendingUsers,
  listAllUserSpecialties,
  listLessons,
  listSpecialties,
  listSubmissions,
  listTasks,
  listStudents,
  listUsers,
  saveAttendance,
  setAttendanceComing,
  setLessonStatus,
  setUserRole,
  renameSpecialty,
  setUserSpecialties,
  setUserStatus,
  setTaskStatus,
  studentProgress,
  touchLastSignIn,
  getUserSpecialtyIds,
  updateSubmission,
  updateUserPassword,
} from "./db";

const MAX_FILE_BYTES = MAX_UPLOAD_BYTES;
const SELECTABLE_TYPES = new Set(FILE_TYPE_PRESETS);
const ID = z.number().int().positive();
const idInput = z.object({ id: ID });
const FORBIDDEN_EXTENSIONS = [
  "exe",
  "msi",
  "bat",
  "cmd",
  "sh",
  "com",
  "scr",
  "ps1",
  "vbs",
  "reg",
  "dll",
  "sys",
];
const USERNAME_RE = /^[a-z0-9_.'-]{3,30}$/;
const pageInput = z
  .object({
    // shortcut: 10 000-dən sonra offset ilə səhifələmə lazımdır.
    limit: z.number().int().min(1).max(10_000).optional(),
    offset: z.number().int().min(0).optional(),
  })
  .optional();

function fileExtension(name: string): string {
  const i = name.lastIndexOf(".");
  return i === -1 ? "" : name.slice(i + 1).toLowerCase();
}

function hasForbiddenExtension(name: string): boolean {
  return name
    .split(/[.\/\\]/)
    .slice(1)
    .some(part => FORBIDDEN_EXTENSIONS.includes(part.toLowerCase()));
}

async function assertSubmissionAccess(
  user: { id: number; role: string },
  sub: { taskId: number; studentId: number }
) {
  const task = await getTaskById(sub.taskId);
  if (
    !(await canSeeStudentWork(user, task, () =>
      getUserSpecialtyIds(sub.studentId)
    ))
  ) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Bu təhvil sizin ixtisasınıza aid deyil",
    });
  }
  return task;
}

async function requireLesson(user: { id: number; role: string }, id: number) {
  const lesson = await getLessonById(id);
  if (!lesson)
    throw new TRPCError({ code: "NOT_FOUND", message: "Dərs tapılmadı" });
  await assertSpecialtyScope(
    user,
    lesson.specialtyId,
    "Bu dərs sizin ixtisasınıza aid deyil"
  );
  return lesson;
}

// Yoklama siyahısı: dərsin ixtisasındakı tələbələr. Ümumi dərsdə yaradan (və admin) hamını,
// digər mentor yalnız öz tələbələrini görür (canSeeStudentWork ilə eyni qayda).
async function lessonRoster(user: { id: number; role: string }, id: number) {
  const lesson = await requireLesson(user, id);
  const ids =
    lesson.specialtyId !== null
      ? [lesson.specialtyId]
      : lesson.createdBy === user.id
        ? undefined
        : await scopeFor(user);
  return { lesson, students: await listStudents(ids) };
}

// Tələbənin eyni anda gözləyən təklif limiti: təsdiq növbəsi dolmasın.
const MAX_PENDING_RESOURCES = 5;

async function requireResource(id: number) {
  const resource = await getResourceById(id);
  if (!resource)
    throw new TRPCError({ code: "NOT_FOUND", message: "Resurs tapılmadı" });
  return resource;
}

// Sətir uzunluğu yuxarı həddi parseBadgePng-dən əvvəl nəhəng gövdəni kəsir (gövdə limiti 4mb).
const BADGE_IMAGE_INPUT = z.string().max(220_000);

function badgeImageBase64(dataUrl: string) {
  const png = parseBadgePng(dataUrl);
  if (!png)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Şəkil PNG olmalı, ən çox 512×512 piksel və 150 KB ola bilər",
    });
  return png.toString("base64");
}

async function requireBadge(id: number) {
  const badge = await getBadgeById(id);
  if (!badge)
    throw new TRPCError({ code: "NOT_FOUND", message: "Rozet tapılmadı" });
  return badge;
}

// Mentor yalnız ortaq ixtisası olan tələbə ilə işləyir; admin hamı ilə.
async function assertStudentInScope(
  user: { id: number; role: string },
  studentId: number
) {
  const ok = await canSeeStudentWork(
    user,
    { specialtyId: null, createdBy: null },
    () => getUserSpecialtyIds(studentId)
  );
  if (!ok)
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Bu tələbə sizin ixtisasınıza aid deyil",
    });
}

async function requireUser(id: number) {
  const user = await getUserById(id);
  if (!user)
    throw new TRPCError({ code: "NOT_FOUND", message: "İstifadəçi tapılmadı" });
  return user;
}

// İstifadəçi tapılmayanda da bcrypt işləsin: cavab vaxtından hesabın varlığı bilinməsin.
let dummyHash: Promise<string> | null = null;
const getDummyHash = () =>
  (dummyHash ??= hashPassword("zeroday-dummy-password-for-timing"));

export const appRouter = router({
  auth: router({
    me: publicProcedure.query(async o => {
      if (!o.ctx.user) return null;
      const { passwordHash: _omit, ...safe } = o.ctx.user as Record<
        string,
        unknown
      >;
      return {
        ...safe,
        specialtyIds: await getUserSpecialtyIds(o.ctx.user.id),
      };
    }),
    register: publicProcedure
      .input(
        z.object({
          name: z.string().trim().min(2).max(120),
          username: z.string().min(3).max(30),
          password: z.string().min(10).max(128),
          email: z.preprocess(
            v => (typeof v === "string" && v.trim() === "" ? undefined : v),
            z.string().trim().max(320).email().optional()
          ),
          specialtyIds: z
            .array(z.number().int().positive())
            .max(100)
            .optional(),
        })
      )
      .mutation(async ({ input }) => {
        assertPassword(input.password);
        const specialtyIds = Array.from(new Set(input.specialtyIds ?? []));
        // Sistemdə ixtisas varsa, qeydiyyatda ən azı biri seçilməlidir.
        if (specialtyIds.length === 0 && (await listSpecialties()).length > 0) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Ən azı bir ixtisas seçin",
          });
        }
        const username = input.username.trim().toLowerCase();
        if (!USERNAME_RE.test(username)) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "İstifadəçi adı 3-30 simvol olmalıdır (a-z, 0-9, _ . ' -)",
          });
        }
        if (await getUserByUsername(username)) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "Bu istifadəçi adı artıq mövcuddur",
          });
        }
        const email = input.email?.toLowerCase().trim() || null;
        if (email && (await getUserByEmail(email))) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "Bu email artıq mövcuddur",
          });
        }
        try {
          const created = await createUserWithSpecialties(
            {
              name: input.name.trim(),
              username,
              email,
              passwordHash: await hashPassword(input.password),
              role: "student",
              status: "pending",
              loginMethod: "password",
            },
            specialtyIds
          );
          if (created === "not_found")
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Seçilən ixtisas tapılmadı",
            });
        } catch (e) {
          if (isUniqueViolation(e))
            throw new TRPCError({
              code: "CONFLICT",
              message: "Bu istifadəçi adı və ya email artıq mövcuddur",
            });
          throw e;
        }
        return { success: true } as const;
      }),
    login: publicProcedure
      .input(
        z.object({
          identifier: z.string().min(1).max(320).optional(),
          email: z.string().max(320).email().optional(),
          password: z.string().min(1).max(256),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const identifier = input.identifier ?? input.email;
        if (!identifier)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Email və ya istifadəçi adı daxil edin",
          });
        const user = await getUserByIdentifier(identifier);
        if (!user?.passwordHash) {
          await verifyPassword(input.password, await getDummyHash());
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "Email, istifadəçi adı və ya şifrə yanlışdır",
          });
        }
        const ok = await verifyPassword(input.password, user.passwordHash);
        if (!ok)
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "Email, istifadəçi adı və ya şifrə yanlışdır",
          });
        if (user.status === "pending")
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Hesabınız administratorun təsdiqini gözləyir",
          });
        if (user.status === "rejected")
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Hesabınız rədd edildi",
          });
        const token = await signSession(user.id, user.sessionVersion ?? 0);
        ctx.res.cookie(COOKIE_NAME, token, {
          ...getSessionCookieOptions(ctx.req),
          maxAge: SESSION_MS,
        });
        await touchLastSignIn(user.id);
        const { passwordHash: _omit, ...safe } = user as Record<
          string,
          unknown
        >;
        return { ...safe, specialtyIds: await getUserSpecialtyIds(user.id) };
      }),
    // Çıxış token'i də etibarsız edir (sessionVersion + 1): kopyalanmış token 7 gün işləməsin.
    // Nəticədə istifadəçi bütün cihazlardan çıxır.
    logout: publicProcedure.mutation(async ({ ctx }) => {
      if (ctx.user) {
        try {
          await bumpSessionVersion(ctx.user.id);
        } catch (e) {
          console.error("[auth] logout sessionVersion bump failed", e);
        }
      }
      ctx.res.clearCookie(COOKIE_NAME, {
        ...getSessionCookieOptions(ctx.req),
        maxAge: -1,
      });
      return { success: true } as const;
    }),
    changePassword: protectedProcedure
      .input(
        z.object({
          current: z.string().min(1).max(256),
          next: z.string().min(10).max(128),
        })
      )
      .mutation(async ({ ctx, input }) => {
        assertPassword(input.next);
        const full = await getUserById(ctx.user.id);
        if (!full?.passwordHash)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Şifrə təyin edilməyib",
          });
        const ok = await verifyPassword(input.current, full.passwordHash);
        if (!ok)
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "Hazırkı şifrə yanlışdır",
          });
        // Şifrə dəyişəndə digər cihazlardakı sessiyalar bağlanır; bu cihaz yeni token alır.
        const version = await updateUserPassword(
          ctx.user.id,
          await hashPassword(input.next)
        );
        if (typeof version === "number") {
          const token = await signSession(ctx.user.id, version);
          ctx.res.cookie(COOKIE_NAME, token, {
            ...getSessionCookieOptions(ctx.req),
            maxAge: SESSION_MS,
          });
        }
        return { success: true } as const;
      }),
  }),
  admin: router({
    users: adminProcedure.input(pageInput).query(async ({ input }) => {
      const [rows, assignments] = await Promise.all([
        listUsers(input?.limit, input?.offset),
        listAllUserSpecialties(),
      ]);
      return rows.map(u => {
        const { passwordHash: _omit, ...safe } = u as Record<string, unknown>;
        return {
          ...safe,
          specialtyIds: assignments
            .filter(a => a.userId === u.id)
            .map(a => a.specialtyId),
        };
      });
    }),
    pending: adminProcedure.input(pageInput).query(async ({ input }) => {
      const rows = await listPendingUsers(input?.limit, input?.offset);
      return rows.map(u => {
        const { passwordHash: _omit, ...safe } = u as Record<string, unknown>;
        return safe;
      });
    }),
    approve: adminProcedure.input(idInput).mutation(async ({ input }) => {
      await requireUser(input.id);
      await setUserStatus(input.id, "approved");
      return { success: true } as const;
    }),
    reject: adminProcedure.input(idInput).mutation(async ({ input }) => {
      await requireUser(input.id);
      await setUserStatus(input.id, "rejected");
      return { success: true } as const;
    }),
    createUser: adminProcedure
      .input(
        z.object({
          email: z.preprocess(
            v => (typeof v === "string" && v.trim() === "" ? undefined : v),
            z.string().trim().max(320).email().nullable().optional()
          ),
          name: z.string().trim().min(1).max(120),
          password: z.string().min(10).max(128),
          username: z.preprocess(
            v => (typeof v === "string" && v.trim() === "" ? undefined : v),
            z.string().trim().min(3).max(30).optional()
          ),
          role: z.enum(["admin", "mentor", "student"]).default("student"),
        })
      )
      .mutation(async ({ input }) => {
        assertPassword(input.password);
        const email = input.email?.toLowerCase().trim() || null;
        if (email && (await getUserByEmail(email)))
          throw new TRPCError({
            code: "CONFLICT",
            message: "Bu email artıq mövcuddur",
          });
        let username: string | null = null;
        if (input.username) {
          username = input.username.trim().toLowerCase();
          if (!USERNAME_RE.test(username))
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "İstifadəçi adı 3-30 simvol olmalıdır (a-z, 0-9, _ . ' -)",
            });
          if (await getUserByUsername(username))
            throw new TRPCError({
              code: "CONFLICT",
              message: "Bu istifadəçi adı artıq mövcuddur",
            });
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
          if (isUniqueViolation(e))
            throw new TRPCError({
              code: "CONFLICT",
              message: "Bu istifadəçi adı və ya email artıq mövcuddur",
            });
          throw e;
        }
        const { passwordHash: _omit, ...safe } = row as Record<string, unknown>;
        return safe;
      }),
    resetPassword: adminProcedure
      .input(z.object({ id: ID, password: z.string().min(10).max(128) }))
      .mutation(async ({ ctx, input }) => {
        assertPassword(input.password);
        await requireUser(input.id);
        const version = await updateUserPassword(
          input.id,
          await hashPassword(input.password)
        );
        // Admin öz şifrəsini sıfırlayırsa, bu cihazdakı sessiyası bağlanmasın.
        if (input.id === ctx.user.id && typeof version === "number") {
          const token = await signSession(ctx.user.id, version);
          ctx.res.cookie(COOKIE_NAME, token, {
            ...getSessionCookieOptions(ctx.req),
            maxAge: SESSION_MS,
          });
        }
        return { success: true } as const;
      }),
    deleteUser: adminProcedure
      .input(idInput)
      .mutation(async ({ ctx, input }) => {
        if (input.id === ctx.user.id)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Öz hesabınızı silə bilməzsiniz",
          });
        await requireUser(input.id);
        await deleteUserCascade(input.id, ctx.user.id);
        return { success: true } as const;
      }),
    setRole: adminProcedure
      .input(z.object({ id: ID, role: z.enum(["admin", "mentor", "student"]) }))
      .mutation(async ({ ctx, input }) => {
        if (input.id === ctx.user.id)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Öz rolunuzu dəyişə bilməzsiniz",
          });
        await requireUser(input.id);
        // Mentorun bir ixtisası olur; hansının qalacağını admin özü seçsin (sildikdə məlumat itməsin).
        if (
          input.role === "mentor" &&
          (await getUserSpecialtyIds(input.id)).length > 1
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "Mentorun bir ixtisası olur — əvvəlcə artıq ixtisasları çıxarın",
          });
        }
        await setUserRole(input.id, input.role);
        return { success: true } as const;
      }),
  }),
  specialties: router({
    list: adminProcedure.query(() => listSpecialties()),
    // Qeydiyyat forması üçün (giriş tələb etmir): yalnız id və ad.
    publicList: publicProcedure.query(async () =>
      (await listSpecialties()).map(s => ({ id: s.id, name: s.name }))
    ),
    // Tələbənin seçim ekranı üçün: yalnız id və ad, öz ixtisasları.
    available: protectedProcedure.query(async ({ ctx }) => {
      const [all, mine] = await Promise.all([
        listSpecialties(),
        getUserSpecialtyIds(ctx.user.id),
      ]);
      return {
        specialties: all.map(s => ({ id: s.id, name: s.name })),
        mine,
        canJoin: ctx.user.role === "student",
      };
    }),
    // Tələbə ixtisasa özü qoşulur; çıxış endpoint-i qəsdən yoxdur — silməni yalnız admin edir.
    join: protectedProcedure
      .input(z.object({ specialtyId: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "student") {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "İxtisası yalnız tələbələr özü seçə bilər",
          });
        }
        const result = await addUserSpecialty(ctx.user.id, input.specialtyId);
        if (result === "not_found")
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "İxtisas tapılmadı",
          });
        return { success: true, alreadyJoined: result === "exists" } as const;
      }),
    assignments: adminProcedure.query(() => listAllUserSpecialties()),
    create: adminProcedure
      .input(z.object({ name: z.string().min(1).max(120) }))
      .mutation(async ({ input }) => {
        try {
          return await createSpecialty(input.name);
        } catch (e) {
          if (isUniqueViolation(e))
            throw new TRPCError({
              code: "CONFLICT",
              message: "Bu ixtisas artıq mövcuddur",
            });
          throw e;
        }
      }),
    rename: adminProcedure
      .input(z.object({ id: ID, name: z.string().min(1).max(120) }))
      .mutation(async ({ input }) => {
        try {
          await renameSpecialty(input.id, input.name);
          return { success: true } as const;
        } catch (e) {
          if (isUniqueViolation(e))
            throw new TRPCError({
              code: "CONFLICT",
              message: "Bu ixtisas artıq mövcuddur",
            });
          throw e;
        }
      }),
    remove: adminProcedure.input(idInput).mutation(async ({ input }) => {
      if ((await countSpecialtyUsage(input.id)) > 0) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Bu ixtisasa bağlı istifadəçi, task, dərs və ya resurs var",
        });
      }
      await deleteSpecialty(input.id);
      return { success: true } as const;
    }),
    setForUser: adminProcedure
      .input(z.object({ userId: ID, specialtyIds: z.array(ID).max(100) }))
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
        listSubmissions(
          undefined,
          undefined,
          undefined,
          specialtyIds,
          ctx.user.id
        ),
        listLessons(false, undefined, undefined, specialtyIds),
      ]);
      return {
        stats: await dashboardStats({
          userId: ctx.user.id,
          staff,
          specialtyIds,
        }),
        tasks,
        lessons,
        submissions,
      };
    }
    const studentSpecialties = (await getUserSpecialtyIds(ctx.user.id)) ?? [];
    const [tasks, submissions, lessons] = await Promise.all([
      listTasks({
        userId: ctx.user.id,
        onlyUnexpired: true,
        specialtyIds: studentSpecialties,
      }),
      listSubmissions(ctx.user.id),
      listLessons(false, undefined, undefined, studentSpecialties),
    ]);
    const stats = await dashboardStats({
      userId: ctx.user.id,
      specialtyIds: studentSpecialties,
      prefetched: { tasks, submissions },
    });
    return { stats, tasks, lessons, submissions };
  }),
  students: router({
    list: mentorProcedure.query(async ({ ctx }) =>
      listStudents(await scopeFor(ctx.user))
    ),
    progress: protectedProcedure
      .input(z.object({ studentId: ID.optional() }).optional())
      .query(async ({ ctx, input }) => {
        const staff = isStaff(ctx.user.role);
        if (!staff && input?.studentId && input.studentId !== ctx.user.id)
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Yalnız öz irəliləyişinizə baxa bilərsiniz",
          });
        const studentId = staff ? input?.studentId : ctx.user.id;
        if (!studentId)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Tələbə seçin",
          });
        const theirs = await getUserSpecialtyIds(studentId);
        let mine: number[] | undefined;
        if (ctx.user.role === "mentor") {
          mine = await getUserSpecialtyIds(ctx.user.id);
          if (!mine.some(id => theirs.includes(id)))
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "Bu tələbə sizin ixtisasınıza aid deyil",
            });
        }
        return studentProgress(studentId, theirs, mine);
      }),
  }),
  tasks: router({
    list: protectedProcedure.input(pageInput).query(async ({ ctx, input }) => {
      const specialtyIds = await scopeFor(ctx.user);
      return isStaff(ctx.user.role)
        ? listTasks({
            userId: ctx.user.id,
            staff: true,
            specialtyIds,
            limit: input?.limit,
            offset: input?.offset,
          })
        : listTasks({
            userId: ctx.user.id,
            onlyUnexpired: true,
            specialtyIds: specialtyIds ?? [],
            limit: input?.limit,
            offset: input?.offset,
          });
    }),
    listAll: mentorProcedure.input(pageInput).query(async ({ ctx, input }) =>
      listTasks({
        includeArchived: true,
        specialtyIds: await scopeFor(ctx.user),
        limit: input?.limit,
        offset: input?.offset,
      })
    ),
    create: mentorProcedure
      .input(
        z.object({
          title: z.string().trim().min(3).max(240),
          description: z.string().trim().min(3).max(20000),
          dueAt: z.string().max(64).optional(),
          allowedTypes: z
            .array(z.string().trim().toLowerCase().max(10))
            .max(20)
            .optional(),
          assigneeIds: z.array(ID).max(1000).optional(),
          rubric: z
            .array(
              z.object({
                label: z.string().trim().min(1).max(120),
                max: z.number().int().min(1).max(10),
              })
            )
            .max(10)
            .optional(),
          specialtyId: z.number().int().nullable().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        let dueAt: Date | null = null;
        if (input.dueAt) {
          dueAt = new Date(input.dueAt);
          if (Number.isNaN(dueAt.getTime()))
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Son tarix yanlışdır",
            });
          if (dueAt.getTime() < Date.now())
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Son tarix keçmişdə ola bilməz",
            });
        }
        const rubric = input.rubric?.length ? input.rubric : null;
        if (rubric && rubric.reduce((sum, r) => sum + r.max, 0) !== 10)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Meyar ballarının cəmi 10 olmalıdır",
          });
        const specialtyId = await resolveCreateSpecialty(
          ctx.user,
          input.specialtyId
        );
        const types = Array.from(new Set(input.allowedTypes ?? []));
        const unknown = types.filter(t => !SELECTABLE_TYPES.has(t));
        if (unknown.length)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `İcazə verilməyən fayl tipi: ${unknown.join(", ")}`,
          });
        const assigneeIds = Array.from(new Set(input.assigneeIds ?? []));
        if (assigneeIds.length) {
          // İxtisaslı tapşırıqda yalnız həmin ixtisasın tələbələri (əks halda tələbə görə və təhvil verə
          // bilmir); ümumi tapşırıqda mentorun ixtisaslarındakı tələbələr (admin: bütün tələbələr).
          const pool =
            specialtyId !== null ? [specialtyId] : await scopeFor(ctx.user);
          const allowed = new Set((await listStudents(pool)).map(u => u.id));
          if (assigneeIds.some(id => !allowed.has(id))) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "Seçilən tələbələrdən bəziləri bu taskın ixtisasında deyil",
            });
          }
        }
        return createTask({
          title: input.title,
          description: input.description,
          dueAt,
          specialtyId,
          status: "active",
          allowedTypes: types.length ? types : DEFAULT_ALLOWED_TYPES,
          assigneeIds: assigneeIds.length ? assigneeIds : null,
          rubric,
          createdBy: ctx.user.id,
        });
      }),
    setStatus: mentorProcedure
      .input(z.object({ id: ID, status: z.enum(["active", "archived"]) }))
      .mutation(async ({ ctx, input }) => {
        const task = await getTaskById(input.id);
        if (!task)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Task tapılmadı",
          });
        await assertCanModify(ctx.user, task);
        await setTaskStatus(input.id, input.status);
        return { success: true } as const;
      }),
    remove: mentorProcedure.input(idInput).mutation(async ({ ctx, input }) => {
      const task = await getTaskById(input.id);
      if (!task)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Task tapılmadı",
        });
      await assertCanModify(ctx.user, task);
      const pending = await countPendingSubmissionsByTask(input.id);
      if (pending > 0) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Qiymətləndirilməmiş təhvil var — əvvəlcə hamısını qiymətləndirin",
        });
      }
      if ((await deleteTaskWithSubmissions(input.id)) === false) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Qiymətləndirilməmiş təhvil var — əvvəlcə hamısını qiymətləndirin",
        });
      }
      return { success: true } as const;
    }),
  }),
  submissions: router({
    list: protectedProcedure
      .input(pageInput)
      .query(async ({ ctx, input }) =>
        isStaff(ctx.user.role)
          ? listSubmissions(
              undefined,
              input?.limit,
              input?.offset,
              await scopeFor(ctx.user),
              ctx.user.id
            )
          : listSubmissions(ctx.user.id, input?.limit, input?.offset)
      ),
    create: protectedProcedure
      .input(
        z.object({
          taskId: ID,
          note: z.string().max(5000).optional(),
          fileName: z.string().max(255).optional(),
          fileData: z.string().optional(),
          fileType: z.string().max(255).optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "student")
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Yalnız tələbələr təhvil verə bilər",
          });
        let fileSize: number | undefined;
        if (input.fileData) {
          const file = checkFileData(input.fileData);
          if (file.size > MAX_FILE_BYTES)
            throw new TRPCError({
              code: "PAYLOAD_TOO_LARGE",
              message: `Fayl ${MAX_UPLOAD_MB}MB-dan böyük ola bilməz`,
            });
          // Yalnız "data:<tip>;base64,<base64>" qəbul olunur: "javascript:" və s. yükləmə linkində XSS idi.
          if (!file.ok)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Fayl məlumatı yanlışdır — faylı yenidən seçin",
            });
          fileSize = file.size;
        }
        const task = await getTaskById(input.taskId);
        if (!task)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Task tapılmadı",
          });
        if (task.specialtyId !== null) {
          const mine = await getUserSpecialtyIds(ctx.user.id);
          if (!mine.includes(task.specialtyId)) {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "Bu task sizin ixtisasınıza aid deyil",
            });
          }
        }
        if (task.status !== "active") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Task arxivdədir — təhvil bağlıdır",
          });
        }
        if (task.dueAt && new Date(task.dueAt).getTime() < Date.now()) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Son tarix keçib — təhvil bağlıdır",
          });
        }
        if (
          task.assigneeIds?.length &&
          !task.assigneeIds.includes(ctx.user.id)
        ) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Bu task sizə təyin edilməyib",
          });
        }
        const existing = await listSubmissions(ctx.user.id);
        if (existing.some(s => s.taskId === input.taskId)) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Artıq təhvil vermisiniz",
          });
        }
        if (input.fileData) {
          const ext = fileExtension(input.fileName ?? "");
          if (!ext)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Faylın genişlənməsi olmalıdır (məs. .pdf)",
            });
          if (
            FORBIDDEN_EXTENSIONS.includes(ext) ||
            hasForbiddenExtension(input.fileName ?? "")
          ) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Bu fayl tipi qadağandır",
            });
          }
          // Boş siyahı "hər şey olar" demək deyil — standart siyahı tətbiq olunur.
          const allowed = (
            task.allowedTypes?.length
              ? task.allowedTypes
              : DEFAULT_ALLOWED_TYPES
          ).map(t => t.toLowerCase());
          if (!allowed.includes(ext)) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `İcazə verilən formatlar: ${allowed.join(", ").toUpperCase()}`,
            });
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
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Artıq təhvil vermisiniz",
            });
          }
          throw e;
        }
      }),
    review: mentorProcedure
      .input(
        z
          .object({
            id: ID,
            feedback: z.string().max(5000).optional(),
            // Rubrikli taskda qiymət scores cəmindən hesablanır, grade nəzərə alınmır.
            grade: z.number().int().min(0).max(10).optional(),
            scores: z.array(z.number().int().min(0).max(10)).max(10).optional(),
          })
          .refine(v => v.grade !== undefined || v.scores !== undefined)
      )
      .mutation(async ({ ctx, input }) => {
        const sub = await getSubmissionById(input.id);
        if (!sub)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Təhvil tapılmadı",
          });
        const task = await assertSubmissionAccess(ctx.user, sub);
        const rubric = task?.rubric;
        let grade = input.grade;
        let scores: number[] | null = null;
        if (rubric?.length) {
          const given = input.scores ?? [];
          if (
            given.length !== rubric.length ||
            given.some((score, i) => score > rubric[i].max)
          )
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Hər meyara düzgün bal yazın",
            });
          scores = given;
          grade = given.reduce((sum, score) => sum + score, 0);
        }
        if (grade === undefined)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Qiymət yazın",
          });
        return updateSubmission(input.id, input.feedback, grade, scores);
      }),
    download: protectedProcedure
      .input(idInput)
      .query(async ({ ctx, input }) => {
        const sub = await getSubmissionById(input.id, true);
        if (!sub)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Təhvil tapılmadı",
          });
        if (!isStaff(ctx.user.role) && sub.studentId !== ctx.user.id) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Bu faylı yükləyə bilməzsiniz",
          });
        }
        if (isStaff(ctx.user.role)) await assertSubmissionAccess(ctx.user, sub);
        if (!sub.fileData)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Fayl artıq silinib",
          });
        return {
          fileName: sub.fileName,
          fileType: sub.fileType,
          fileData: sub.fileData,
        };
      }),
  }),
  exams: examRouter,
  audit: router({
    list: adminProcedure
      .input(pageInput)
      .query(({ input }) => listAuditLog(input?.limit, input?.offset)),
  }),
  resources: router({
    list: protectedProcedure.query(async ({ ctx }) =>
      listResources(
        await scopeFor(ctx.user),
        isStaff(ctx.user.role) ? undefined : ctx.user.id
      )
    ),
    create: protectedProcedure
      .input(
        z.object({
          title: z.string().trim().min(3).max(240),
          url: z
            .string()
            .trim()
            .max(2000)
            .url()
            .regex(/^https?:\/\//i),
          description: z.string().trim().max(2000).optional(),
          specialtyId: z.number().int().nullable().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const staff = isStaff(ctx.user.role);
        if (
          !staff &&
          (await countPendingResources(ctx.user.id)) >= MAX_PENDING_RESOURCES
        )
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Ən çox ${MAX_PENDING_RESOURCES} təklif təsdiq gözləyə bilər`,
          });
        // Admin olmayan yalnız öz ixtisasına əlavə edir (ümumi resurs yaratmır).
        const specialtyId = await resolveCreateSpecialty(
          ctx.user,
          input.specialtyId
        );
        await createResource({
          title: input.title,
          url: input.url,
          description: input.description || null,
          specialtyId,
          approved: staff,
          createdBy: ctx.user.id,
        });
        return { success: true } as const;
      }),
    approve: mentorProcedure.input(idInput).mutation(async ({ ctx, input }) => {
      await assertCanModify(ctx.user, await requireResource(input.id));
      await approveResource(input.id);
      return { success: true } as const;
    }),
    remove: protectedProcedure
      .input(idInput)
      .mutation(async ({ ctx, input }) => {
        const resource = await requireResource(input.id);
        if (isStaff(ctx.user.role)) await assertCanModify(ctx.user, resource);
        else if (resource.createdBy !== ctx.user.id || resource.approved)
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Yalnız öz gözləyən təklifinizi silə bilərsiniz",
          });
        await deleteResource(input.id);
        return { success: true } as const;
      }),
  }),
  badges: router({
    // Tələbə yalnız öz rozetlərini görür (giriş yoxdur: başqasının id-si verilə bilməz).
    mine: protectedProcedure.query(({ ctx }) => listStudentBadges(ctx.user.id)),
    list: mentorProcedure.query(async ({ ctx }) =>
      listBadges(await scopeFor(ctx.user))
    ),
    create: mentorProcedure
      .input(
        z.object({
          name: z.string().trim().min(2).max(40),
          description: z.string().trim().max(200).optional(),
          // Öz şəkli olan rozetdə rəng/şəkil yalnız ehtiyat görünüşdür.
          color: z
            .enum(Object.keys(BADGE_COLORS) as [BadgeColor, ...BadgeColor[]])
            .default("slate"),
          shape: z.enum(BADGE_SHAPES).default("star"),
          image: BADGE_IMAGE_INPUT.optional(),
          specialtyId: z.number().int().nullable().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        if ((await countBadges()) >= MAX_BADGE_TYPES)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Ən çox ${MAX_BADGE_TYPES} rozet çeşidi ola bilər`,
          });
        const imageData =
          input.image === undefined ? null : badgeImageBase64(input.image);
        await createBadge({
          name: input.name,
          description: input.description || null,
          color: input.color,
          shape: input.shape,
          imageData,
          imageUpdatedAt: imageData ? new Date() : null,
          specialtyId: await resolveCreateSpecialty(
            ctx.user,
            input.specialtyId
          ),
          createdBy: ctx.user.id,
        });
        return { success: true } as const;
      }),
    remove: mentorProcedure.input(idInput).mutation(async ({ ctx, input }) => {
      await assertCanModify(ctx.user, await requireBadge(input.id));
      await deleteBadge(input.id);
      return { success: true } as const;
    }),
    // image: null → şəkil silinir, rozet hazır rəng+şəkil görünüşünə qayıdır.
    setImage: mentorProcedure
      .input(z.object({ id: ID, image: BADGE_IMAGE_INPUT.nullable() }))
      .mutation(async ({ ctx, input }) => {
        await assertCanModify(ctx.user, await requireBadge(input.id));
        await setBadgeImage(
          input.id,
          input.image === null ? null : badgeImageBase64(input.image)
        );
        return { success: true } as const;
      }),
    forStudent: mentorProcedure
      .input(z.object({ studentId: ID }))
      .query(async ({ ctx, input }) => {
        await assertStudentInScope(ctx.user, input.studentId);
        return listStudentBadges(input.studentId);
      }),
    award: mentorProcedure
      .input(z.object({ badgeId: ID, studentId: ID }))
      .mutation(async ({ ctx, input }) => {
        const badge = await requireBadge(input.badgeId);
        await assertSpecialtyScope(
          ctx.user,
          badge.specialtyId,
          "Bu rozet sizin ixtisasınıza aid deyil"
        );
        const student = await requireUser(input.studentId);
        if (student.role !== "student")
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Rozet yalnız tələbəyə verilir",
          });
        await assertStudentInScope(ctx.user, input.studentId);
        try {
          await createBadgeAward({
            badgeId: input.badgeId,
            studentId: input.studentId,
            awardedBy: ctx.user.id,
          });
        } catch (e) {
          if (isUniqueViolation(e))
            throw new TRPCError({
              code: "CONFLICT",
              message: "Bu tələbədə bu rozet artıq var",
            });
          throw e;
        }
        return { success: true } as const;
      }),
    revoke: mentorProcedure.input(idInput).mutation(async ({ ctx, input }) => {
      const award = await getBadgeAwardById(input.id);
      if (!award)
        throw new TRPCError({ code: "NOT_FOUND", message: "Rozet tapılmadı" });
      await assertStudentInScope(ctx.user, award.studentId);
      await deleteBadgeAward(input.id);
      return { success: true } as const;
    }),
  }),
  lessons: router({
    list: protectedProcedure
      .input(pageInput)
      .query(async ({ ctx, input }) =>
        listLessons(
          false,
          input?.limit,
          input?.offset,
          await scopeFor(ctx.user)
        )
      ),
    listAll: mentorProcedure
      .input(pageInput)
      .query(async ({ ctx, input }) =>
        listLessons(true, input?.limit, input?.offset, await scopeFor(ctx.user))
      ),
    create: mentorProcedure
      .input(
        z.object({
          title: z.string().trim().min(1).max(240),
          instructor: z.string().trim().min(1).max(160),
          track: z.string().trim().min(1).max(120),
          room: z.string().max(120).optional(),
          startsAt: z.string().max(64),
          endsAt: z.string().max(64),
          specialtyId: z.number().int().nullable().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const startsAt = new Date(input.startsAt);
        const endsAt = new Date(input.endsAt);
        if (
          Number.isNaN(startsAt.getTime()) ||
          Number.isNaN(endsAt.getTime())
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Dərs tarixi yanlışdır",
          });
        }
        if (endsAt.getTime() <= startsAt.getTime()) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Bitmə vaxtı başlanğıcdan sonra olmalıdır",
          });
        }
        const specialtyId = await resolveCreateSpecialty(
          ctx.user,
          input.specialtyId
        );
        return createLesson({
          title: input.title,
          instructor: input.instructor,
          track: input.track,
          room: input.room ?? null,
          startsAt,
          endsAt,
          specialtyId,
          status: "active",
          createdBy: ctx.user.id,
        });
      }),
    setStatus: mentorProcedure
      .input(z.object({ id: ID, status: z.enum(["active", "archived"]) }))
      .mutation(async ({ ctx, input }) => {
        const lesson = await getLessonById(input.id);
        if (!lesson)
          throw new TRPCError({ code: "NOT_FOUND", message: "Dərs tapılmadı" });
        await assertCanModify(ctx.user, lesson);
        await setLessonStatus(input.id, input.status);
        return { success: true } as const;
      }),
    remove: mentorProcedure.input(idInput).mutation(async ({ ctx, input }) => {
      const lesson = await getLessonById(input.id);
      if (!lesson)
        throw new TRPCError({ code: "NOT_FOUND", message: "Dərs tapılmadı" });
      await assertCanModify(ctx.user, lesson);
      if (!(await deleteLesson(input.id)))
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Yoklaması olan dərs silinmir — arxivləyin",
        });
      return { success: true } as const;
    }),
    myAttendance: protectedProcedure.query(({ ctx }) =>
      listAttendanceForStudent(ctx.user.id)
    ),
    rsvp: protectedProcedure
      .input(z.object({ id: ID, coming: z.boolean() }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "student")
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Bu əməliyyat yalnız tələbələr üçündür",
          });
        const lesson = await requireLesson(ctx.user, input.id);
        if (
          lesson.status !== "active" ||
          lesson.startsAt.getTime() <= Date.now()
        )
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Dərs artıq başlayıb",
          });
        await setAttendanceComing(input.id, ctx.user.id, input.coming);
        return { success: true } as const;
      }),
    attendance: mentorProcedure.input(idInput).query(async ({ ctx, input }) => {
      const { students } = await lessonRoster(ctx.user, input.id);
      const marks = new Map(
        (await listLessonAttendance(input.id)).map(m => [m.studentId, m])
      );
      return students.map(s => ({
        id: s.id,
        name: s.name,
        coming: marks.get(s.id)?.coming ?? false,
        present: marks.get(s.id)?.present ?? null,
      }));
    }),
    markAttendance: mentorProcedure
      .input(z.object({ id: ID, presentIds: z.array(ID).max(5000) }))
      .mutation(async ({ ctx, input }) => {
        const { lesson, students } = await lessonRoster(ctx.user, input.id);
        if (lesson.startsAt.getTime() > Date.now())
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Dərs hələ başlamayıb",
          });
        const roster = students.map(s => s.id);
        const present = new Set(input.presentIds);
        await saveAttendance(
          input.id,
          roster,
          roster.filter(id => present.has(id))
        );
        return { success: true } as const;
      }),
  }),
});
export type AppRouter = typeof appRouter;
