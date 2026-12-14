import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { Exam, ExamAttempt } from "../drizzle/schema";
import { hashPassword, verifyPassword } from "./_core/auth";
import {
  clearExamCodeFailures,
  examCodeLockRemainingMs,
  recordExamCodeFailure,
} from "./_core/examCodeGuard";
import { mentorProcedure, protectedProcedure, router } from "./_core/trpc";
import {
  countExamAttempts,
  createAttempt,
  createExam,
  deleteExam,
  finalizeAttempt,
  getAttempt,
  getExamById,
  getUserSpecialtyIds,
  listAllUserSpecialties,
  listAttemptAnswers,
  listExamAnswers,
  listExamAttempts,
  listExamQuestions,
  listExams,
  listStudentAttempts,
  replaceExamQuestions,
  updateExam,
  upsertExamAnswer,
} from "./db";
import {
  MAX_QUESTIONS,
  buildAttemptOrder,
  computeDeadline,
  computeResult,
  gradeAttempt,
  ipAllowed,
  maxScore,
  normalizeAnswer,
  normalizeQuestion,
  parseIpRules,
  passPercentLocked,
  presentQuestions,
  questionInputSchema,
  studentCanSeeResult,
  type StoredQuestion,
} from "./exams";
import { MAX_DOCX_BYTES, parseExamDocx } from "./examImport";
import { isUniqueViolation } from "./pgError";
import {
  assertCanModify,
  assertSpecialtyScope,
  isStaff,
  resolveCreateSpecialty,
  scopeFor,
} from "./scope";

const SCOPE_MSG = "Bu imtahan sizin ixtisasınıza aid deyil";
// Şəbəkə gecikməsi üçün: son saniyədə göndərilən cavab itməsin.
const SAVE_GRACE_MS = 5_000;

const examMetaInput = z.object({
  title: z.string().trim().min(3).max(240),
  description: z.string().trim().max(5000).nullable().optional(),
  durationMin: z.number().int().min(1).max(600),
  opensAt: z.string().nullable().optional(),
  closesAt: z.string().nullable().optional(),
  passPercent: z.number().int().min(1).max(100),
  resultsMode: z.enum(["immediate", "manual"]).optional(),
  shuffle: z.boolean().optional(),
  allowedIps: z.array(z.string().trim().max(64)).max(50).nullable().optional(),
  specialtyId: z.number().int().nullable().optional(),
});

const answerInput = z.object({
  choices: z.array(z.number().int()).max(20),
});

function parseDate(
  value: string | null | undefined,
  label: string
): Date | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime()))
    throw new TRPCError({ code: "BAD_REQUEST", message: `${label} yanlışdır` });
  return d;
}

function parseMeta(input: z.infer<typeof examMetaInput>) {
  const opensAt = parseDate(input.opensAt, "Başlama vaxtı");
  const closesAt = parseDate(input.closesAt, "Bitmə vaxtı");
  if (opensAt && closesAt && closesAt.getTime() <= opensAt.getTime()) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Bitmə vaxtı başlanğıcdan sonra olmalıdır",
    });
  }
  const allowedIps = (input.allowedIps ?? [])
    .map(r => r.trim())
    .filter(Boolean);
  const parsed = parseIpRules(allowedIps);
  if (!parsed.ok)
    throw new TRPCError({ code: "BAD_REQUEST", message: parsed.error });
  return {
    title: input.title,
    description: input.description || null,
    durationMin: input.durationMin,
    opensAt,
    closesAt,
    passPercent: input.passPercent,
    shuffle: input.shuffle ?? true,
    allowedIps: allowedIps.length ? allowedIps : null,
  };
}

// Staff üçün: şifrə hash'i heç vaxt çölə çıxmır.
function staffExamView(exam: Exam) {
  const { accessCodeHash, ...rest } = exam;
  return { ...rest, hasAccessCode: !!accessCodeHash };
}

// "read": ixtisas daxilində baxmaq. "write": dəyişmək — ümumi imtahanı yalnız admin və ya yaradan.
async function requireStaffExam(
  user: { id: number; role: string },
  id: number,
  mode: "read" | "write" = "write"
) {
  const exam = await getExamById(id);
  if (!exam)
    throw new TRPCError({ code: "NOT_FOUND", message: "İmtahan tapılmadı" });
  if (mode === "write") await assertCanModify(user, exam, SCOPE_MSG);
  else await assertSpecialtyScope(user, exam.specialtyId, SCOPE_MSG);
  return exam;
}

// Ümumi imtahanın nəticələri: yaradan olmayan mentor yalnız öz ixtisaslarındakı tələbələri görür.
async function visibleStudentFilter(
  user: { id: number; role: string },
  exam: Pick<Exam, "specialtyId" | "createdBy">
) {
  if (
    user.role === "admin" ||
    exam.specialtyId !== null ||
    exam.createdBy === user.id
  )
    return () => true;
  const [mine, all] = await Promise.all([
    getUserSpecialtyIds(user.id),
    listAllUserSpecialties(),
  ]);
  const allowed = new Set(
    all.filter(a => mine.includes(a.specialtyId)).map(a => a.userId)
  );
  return (studentId: number) => allowed.has(studentId);
}

// Tələbə üçün: başqa ixtisasın və ya qaralama imtahanı "tapılmadı" kimi görünür.
async function requireStudentExam(
  user: { id: number; role: string },
  id: number
) {
  if (user.role !== "student")
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Yalnız tələbələr imtahan verə bilər",
    });
  const exam = await getExamById(id);
  const notFound = new TRPCError({
    code: "NOT_FOUND",
    message: "İmtahan tapılmadı",
  });
  if (!exam || exam.status === "draft") throw notFound;
  if (exam.specialtyId !== null) {
    const mine = await getUserSpecialtyIds(user.id);
    if (!mine.includes(exam.specialtyId)) throw notFound;
  }
  return exam;
}

async function storedQuestions(examId: number): Promise<StoredQuestion[]> {
  return (await listExamQuestions(examId)).map(q => ({
    id: q.id,
    type: q.type,
    text: q.text,
    options: q.options,
    correct: q.correct,
    points: q.points,
  }));
}

async function finalize(
  attempt: Pick<ExamAttempt, "id" | "examId">,
  loaded?: StoredQuestion[]
) {
  const [questions, answers] = await Promise.all([
    loaded ?? storedQuestions(attempt.examId),
    listAttemptAnswers(attempt.id),
  ]);
  const result = gradeAttempt(
    questions,
    answers.map(a => ({ questionId: a.questionId, answer: a.answer }))
  );
  await finalizeAttempt(attempt.id, result);
  return result;
}

function assertExamIp(ip: string | undefined, exam: Pick<Exam, "allowedIps">) {
  if (!ipAllowed(ip, exam.allowedIps)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Bu imtahan yalnız imtahan otağından verilə bilər",
    });
  }
}

const isExpired = (
  attempt: Pick<ExamAttempt, "deadlineAt">,
  now = Date.now()
) => attempt.deadlineAt.getTime() <= now;

// Tələbəyə görünən nəticə: elan olunmayıbsa null.
function studentResult(
  exam: Pick<Exam, "resultsMode" | "resultsVisible" | "passPercent">,
  attempt: Pick<ExamAttempt, "status" | "score">,
  max: number
) {
  if (!studentCanSeeResult(exam, attempt) || attempt.score === null)
    return null;
  return computeResult(attempt.score, max, exam.passPercent);
}

export const examRouter = router({
  // Staff: ixtisas daxilindəki bütün imtahanlar. Tələbə: aktiv/bağlı imtahanlar + öz cəhdi (suallarsız).
  list: protectedProcedure.query(async ({ ctx }) => {
    if (isStaff(ctx.user.role)) {
      return {
        role: "staff" as const,
        exams: await listExams({ specialtyIds: await scopeFor(ctx.user) }),
      };
    }
    const mine = await getUserSpecialtyIds(ctx.user.id);
    const now = Date.now();
    const rows = await listExams({ specialtyIds: mine });
    let attempts = await listStudentAttempts(ctx.user.id);
    // Vaxtı bitib təhvil verilməmiş öz cəhdlərini bağla ki, nəticə (dərhal rejimində) görünsün.
    const stale = attempts.filter(
      a => a.status === "in_progress" && isExpired(a, now)
    );
    if (stale.length) {
      for (const a of stale) await finalize(a);
      attempts = await listStudentAttempts(ctx.user.id);
    }
    const exams = rows
      .filter(e => e.status !== "draft")
      .map(e => {
        const a = attempts.find(x => x.examId === e.id);
        const open =
          e.status === "active" &&
          (!e.opensAt || e.opensAt.getTime() <= now) &&
          (!e.closesAt || e.closesAt.getTime() > now);
        return {
          id: e.id,
          title: e.title,
          description: e.description,
          durationMin: e.durationMin,
          opensAt: e.opensAt,
          closesAt: e.closesAt,
          status: e.status,
          open,
          questionCount: e.questionCount,
          passPercent: e.passPercent,
          attempt: a
            ? {
                status: a.status,
                deadlineAt: a.deadlineAt,
                submittedAt: a.submittedAt,
                result: studentResult(e, a, e.maxScore),
              }
            : null,
        };
      });
    return { role: "student" as const, exams };
  }),

  get: mentorProcedure
    .input(z.object({ id: z.number().int() }))
    .query(async ({ ctx, input }) => {
      const exam = await requireStaffExam(ctx.user, input.id, "read");
      const [questions, attemptCount] = await Promise.all([
        storedQuestions(exam.id),
        countExamAttempts(exam.id),
      ]);
      return {
        exam: staffExamView(exam),
        questions,
        attemptCount,
        maxScore: maxScore(questions),
        passPercentLocked: passPercentLocked(exam, attemptCount),
      };
    }),

  create: mentorProcedure
    .input(examMetaInput)
    .mutation(async ({ ctx, input }) => {
      const meta = parseMeta(input);
      if (meta.closesAt && meta.closesAt.getTime() < Date.now()) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Bitmə vaxtı keçmişdə ola bilməz",
        });
      }
      const specialtyId = await resolveCreateSpecialty(
        ctx.user,
        input.specialtyId
      );
      const exam = await createExam({
        ...meta,
        resultsMode: input.resultsMode ?? "manual",
        specialtyId,
        status: "draft",
        createdBy: ctx.user.id,
      });
      return staffExamView(exam);
    }),

  update: mentorProcedure
    .input(examMetaInput.extend({ id: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      const exam = await requireStaffExam(ctx.user, input.id);
      const meta = parseMeta(input);
      const resultsMode = input.resultsMode ?? exam.resultsMode;
      // "Dərhal"da tələbələr nəticəni artıq görüb: "elan"a qaytarıb faizi dəyişmək olmasın.
      if (
        exam.resultsMode === "immediate" &&
        resultsMode === "manual" &&
        (await countExamAttempts(exam.id)) > 0
      ) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Cəhd olan imtahanda nəticə elanı rejimi geri dəyişdirilə bilməz",
        });
      }
      if (meta.passPercent !== exam.passPercent) {
        const attempts = await countExamAttempts(exam.id);
        // Həm köhnə, həm yeni rejimə görə yoxla: rejimi "dərhal"a keçirib eyni anda faizi dəyişmək olmaz.
        if (
          passPercentLocked(exam, attempts) ||
          passPercentLocked({ ...exam, resultsMode }, attempts)
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "Nəticələr artıq tələbələrə göstərilib — keçid faizi dəyişdirilə bilməz",
          });
        }
      }
      // İxtisas dəyişikliyi: mentor yalnız öz ixtisasına keçirə bilər.
      const specialtyId =
        input.specialtyId === undefined
          ? exam.specialtyId
          : await resolveCreateSpecialty(ctx.user, input.specialtyId);
      await updateExam(exam.id, { ...meta, resultsMode, specialtyId });
      return { success: true } as const;
    }),

  setAccessCode: mentorProcedure
    .input(
      z.object({
        id: z.number().int(),
        code: z
          .string()
          .trim()
          .min(6, "İmtahan şifrəsi ən az 6 simvol olmalıdır")
          .max(64),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const exam = await requireStaffExam(ctx.user, input.id);
      await updateExam(exam.id, {
        accessCodeHash: await hashPassword(input.code),
      });
      return { success: true } as const;
    }),

  setStatus: mentorProcedure
    .input(
      z.object({
        id: z.number().int(),
        status: z.enum(["draft", "active", "closed"]),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const exam = await requireStaffExam(ctx.user, input.id);
      if (input.status === "active") {
        if (!exam.accessCodeHash)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Əvvəlcə imtahan şifrəsini təyin edin",
          });
        const questions = await storedQuestions(exam.id);
        if (questions.length === 0)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "İmtahanda sual yoxdur",
          });
        if (maxScore(questions) <= 0) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Sualların ümumi balı 0-dan böyük olmalıdır",
          });
        }
      }
      if (input.status === "draft" && (await countExamAttempts(exam.id)) > 0) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Artıq başlanmış imtahan qaralamaya qaytarıla bilməz",
        });
      }
      await updateExam(exam.id, { status: input.status });
      return { success: true } as const;
    }),

  // "Mentor elan edəndə" rejimində nəticələri elan et. Geri alınmır: əks halda keçid faizinin
  // kilidi açılır və artıq görülmüş nəticə dəyişə bilərdi.
  setResultsVisible: mentorProcedure
    .input(z.object({ id: z.number().int(), visible: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const exam = await requireStaffExam(ctx.user, input.id);
      if (!input.visible && exam.resultsVisible)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Elan olunmuş nəticələr gizlədilə bilməz",
        });
      await updateExam(exam.id, { resultsVisible: input.visible });
      return { success: true } as const;
    }),

  replaceQuestions: mentorProcedure
    .input(
      z.object({
        id: z.number().int(),
        questions: z.array(questionInputSchema).min(1).max(MAX_QUESTIONS),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const exam = await requireStaffExam(ctx.user, input.id);
      if ((await countExamAttempts(exam.id)) > 0) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "İmtahana başlanılıb — suallar artıq dəyişdirilə bilməz",
        });
      }
      const normalized = [];
      for (let i = 0; i < input.questions.length; i++) {
        const r = normalizeQuestion(input.questions[i]);
        if (!r.ok)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Sual ${i + 1}: ${r.error}`,
          });
        normalized.push(r.value);
      }
      await replaceExamQuestions(exam.id, normalized);
      return { count: normalized.length, maxScore: maxScore(normalized) };
    }),

  // Word faylından sualları oxuyur və ön baxış qaytarır. Bazaya heç nə yazmır; mentor təsdiq
  // edəndə suallar replaceQuestions ilə saxlanılır (orada yenidən yoxlanılır).
  parseWord: mentorProcedure
    .input(
      z.object({
        fileName: z.string().max(255),
        fileData: z.string().max(Math.ceil(MAX_DOCX_BYTES * 1.4) + 200),
      })
    )
    .mutation(async ({ input }) => {
      if (!/\.docx$/i.test(input.fileName)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Yalnız .docx (Word) faylı yükləyin",
        });
      }
      const base64 = input.fileData.includes(",")
        ? input.fileData.split(",")[1]
        : input.fileData;
      const result = await parseExamDocx(Buffer.from(base64 ?? "", "base64"));
      const count = (t: string) =>
        result.questions.filter(q => q.type === t).length;
      return {
        ...result,
        summary: {
          total: result.questions.length,
          single: count("single"),
          multiple: count("multiple"),
          trueFalse: count("true_false"),
          maxScore: result.questions.reduce((s, q) => s + (q.points ?? 1), 0),
        },
      };
    }),

  remove: mentorProcedure
    .input(z.object({ id: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      const exam = await requireStaffExam(ctx.user, input.id);
      if (exam.status !== "closed" && (await countExamAttempts(exam.id)) > 0) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Artıq başlanmış imtahanı silmək üçün əvvəlcə onu bağlayın",
        });
      }
      await deleteExam(exam.id);
      return { success: true } as const;
    }),

  // Tələbə: şifrə ilə cəhd açır. Davam edən cəhd varsa şifrəsiz qaytarılır (səhifə yenilənəndə).
  start: protectedProcedure
    .input(z.object({ examId: z.number().int(), code: z.string().max(64) }))
    .mutation(async ({ ctx, input }) => {
      const exam = await requireStudentExam(ctx.user, input.examId);
      const now = Date.now();
      const existing = await getAttempt(exam.id, ctx.user.id);
      if (existing) {
        if (existing.status === "in_progress" && !isExpired(existing, now)) {
          return {
            attemptId: existing.id,
            deadlineAt: existing.deadlineAt,
            resumed: true,
          };
        }
        if (existing.status === "in_progress") await finalize(existing);
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Siz bu imtahanı artıq vermisiniz",
        });
      }
      if (exam.status !== "active")
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "İmtahan bağlıdır",
        });
      if (exam.opensAt && exam.opensAt.getTime() > now)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "İmtahan hələ başlamayıb",
        });
      if (exam.closesAt && exam.closesAt.getTime() <= now)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "İmtahanın vaxtı bitib",
        });
      assertExamIp(ctx.req.ip, exam);
      const lockMs = examCodeLockRemainingMs(exam.id, ctx.user.id, now);
      if (lockMs > 0) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: `Çox səhv cəhd edildi. ${Math.ceil(lockMs / 60_000)} dəqiqə sonra yenidən cəhd edin`,
        });
      }
      if (!exam.accessCodeHash)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "İmtahan şifrəsi təyin edilməyib",
        });
      // Cəhd şifrə yoxlanmazdan ƏVVƏL sayılır: kilid yoxlaması ilə sayğac arasında await olsa,
      // eyni anda gələn sorğuların hamısı kilidi keçir. Düzgün şifrədə sayğac sıfırlanır.
      const left = recordExamCodeFailure(exam.id, ctx.user.id, now);
      if (!(await verifyPassword(input.code.trim(), exam.accessCodeHash))) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message:
            left > 0
              ? `İmtahan şifrəsi yanlışdır (qalan cəhd: ${left})`
              : "İmtahan şifrəsi yanlışdır. 15 dəqiqə sonra yenidən cəhd edin",
        });
      }
      clearExamCodeFailures(exam.id, ctx.user.id);
      const questions = await storedQuestions(exam.id);
      if (questions.length === 0)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "İmtahanda sual yoxdur",
        });
      const order = buildAttemptOrder(questions, exam.shuffle);
      try {
        const attempt = await createAttempt({
          examId: exam.id,
          studentId: ctx.user.id,
          deadlineAt: computeDeadline(
            new Date(now),
            exam.durationMin,
            exam.closesAt
          ),
          ...order,
          ip: ctx.req.ip ?? null,
        });
        return {
          attemptId: attempt.id,
          deadlineAt: attempt.deadlineAt,
          resumed: false,
        };
      } catch (e) {
        // Eyni anda iki "Başla" sorğusu: ikincisi mövcud cəhdi qaytarır.
        if (!isUniqueViolation(e)) throw e;
        const again = await getAttempt(exam.id, ctx.user.id);
        if (!again) throw e;
        return {
          attemptId: again.id,
          deadlineAt: again.deadlineAt,
          resumed: true,
        };
      }
    }),

  // Tələbə: davam edən cəhdin sualları (düzgün cavabsız) və saxlanmış cavabları;
  // bitmiş cəhddə yalnız nəticə (elan olunubsa) — suallar və düzgün cavablar heç vaxt.
  attempt: protectedProcedure
    .input(z.object({ examId: z.number().int() }))
    .query(async ({ ctx, input }) => {
      const exam = await requireStudentExam(ctx.user, input.examId);
      let attempt = await getAttempt(exam.id, ctx.user.id);
      if (!attempt)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "İmtahana hələ başlamamısınız",
        });
      if (
        attempt.status === "in_progress" &&
        (isExpired(attempt) || exam.status !== "active")
      ) {
        await finalize(attempt);
        attempt = (await getAttempt(exam.id, ctx.user.id)) ?? attempt;
      }
      const base = {
        exam: {
          id: exam.id,
          title: exam.title,
          description: exam.description,
          passPercent: exam.passPercent,
        },
        status: attempt.status,
        deadlineAt: attempt.deadlineAt,
        serverNow: new Date(),
      };
      const questions = await storedQuestions(exam.id);
      if (attempt.status === "finished") {
        return {
          ...base,
          questions: [],
          answers: {},
          result: studentResult(exam, attempt, maxScore(questions)),
        };
      }
      assertExamIp(ctx.req.ip, exam);
      const answers = await listAttemptAnswers(attempt.id);
      return {
        ...base,
        questions: presentQuestions(questions, attempt),
        answers: Object.fromEntries(
          answers.map(a => [String(a.questionId), a.answer])
        ),
        result: null,
      };
    }),

  saveAnswer: protectedProcedure
    .input(
      z.object({
        examId: z.number().int(),
        questionId: z.number().int(),
        answer: answerInput,
      })
    )
    .mutation(async ({ ctx, input }) => {
      const exam = await requireStudentExam(ctx.user, input.examId);
      const attempt = await getAttempt(exam.id, ctx.user.id);
      if (!attempt || attempt.status !== "in_progress") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Aktiv imtahan cəhdi yoxdur",
        });
      }
      if (
        exam.status !== "active" ||
        attempt.deadlineAt.getTime() + SAVE_GRACE_MS <= Date.now()
      ) {
        await finalize(attempt);
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "İmtahanın vaxtı bitib",
        });
      }
      assertExamIp(ctx.req.ip, exam);
      const question = (await storedQuestions(exam.id)).find(
        q => q.id === input.questionId
      );
      if (!question)
        throw new TRPCError({ code: "NOT_FOUND", message: "Sual tapılmadı" });
      const normalized = normalizeAnswer(question, input.answer);
      if (!normalized.ok)
        throw new TRPCError({ code: "BAD_REQUEST", message: normalized.error });
      await upsertExamAnswer(attempt.id, question.id, normalized.value);
      return { savedAt: new Date() };
    }),

  submit: protectedProcedure
    .input(z.object({ examId: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      const exam = await requireStudentExam(ctx.user, input.examId);
      const attempt = await getAttempt(exam.id, ctx.user.id);
      if (!attempt)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "İmtahana hələ başlamamısınız",
        });
      if (attempt.status === "in_progress") await finalize(attempt);
      const finished = (await getAttempt(exam.id, ctx.user.id)) ?? attempt;
      return {
        result: studentResult(
          exam,
          finished,
          maxScore(await storedQuestions(exam.id))
        ),
      };
    }),

  // Staff: bütün cəhdlər, nəticələr və xülasə. Vaxtı bitmiş, təhvil verilməmiş cəhdlər burada bağlanır.
  results: mentorProcedure
    .input(z.object({ id: z.number().int() }))
    .query(async ({ ctx, input }) => {
      const exam = await requireStaffExam(ctx.user, input.id, "read");
      const now = Date.now();
      let attempts = await listExamAttempts(exam.id);
      const questions = await storedQuestions(exam.id);
      const stale = attempts.filter(
        a =>
          a.status === "in_progress" &&
          (a.deadlineAt.getTime() + SAVE_GRACE_MS <= now ||
            exam.status === "closed")
      );
      if (stale.length) {
        for (const a of stale) await finalize(a, questions);
        attempts = await listExamAttempts(exam.id);
      }
      const answers = await listExamAnswers(exam.id);
      const max = maxScore(questions);
      const visible = await visibleStudentFilter(ctx.user, exam);
      const rows = attempts
        .filter(a => visible(a.studentId))
        .map(a => ({
          id: a.id,
          studentId: a.studentId,
          studentName: a.studentName,
          studentUsername: a.studentUsername,
          startedAt: a.startedAt,
          deadlineAt: a.deadlineAt,
          submittedAt: a.submittedAt,
          status: a.status,
          ip: a.ip,
          result:
            a.status === "finished" && a.score !== null
              ? computeResult(a.score, max, exam.passPercent)
              : null,
          answers: answers.filter(x => x.attemptId === a.id),
        }));
      const finished = rows
        .map(r => r.result)
        .filter((r): r is NonNullable<typeof r> => !!r);
      const passed = finished.filter(r => r.passed).length;
      const avg = (xs: number[]) =>
        xs.length
          ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10
          : null;
      return {
        exam: staffExamView(exam),
        questions,
        maxScore: max,
        attempts: rows,
        summary: {
          attempts: rows.length,
          finished: finished.length,
          inProgress: rows.length - finished.length,
          passed,
          failed: finished.length - passed,
          passRate: finished.length
            ? Math.round((passed * 1000) / finished.length) / 10
            : null,
          averagePercent: avg(finished.map(r => r.percent)),
          highestPercent: finished.length
            ? Math.max(...finished.map(r => r.percent))
            : null,
          lowestPercent: finished.length
            ? Math.min(...finished.map(r => r.percent))
            : null,
        },
      };
    }),
});
