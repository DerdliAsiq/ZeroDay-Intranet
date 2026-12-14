import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import { hashPassword } from "./_core/auth";
import { resetExamCodeGuard } from "./_core/examCodeGuard";

vi.mock("./db", async importOriginal => {
  const mod = await importOriginal<typeof import("./db")>();
  return {
    ...mod,
    getUserSpecialtyIds: vi.fn(),
    getExamById: vi.fn(),
    listExams: vi.fn(),
    listExamQuestions: vi.fn(),
    countExamAttempts: vi.fn(),
    getAttempt: vi.fn(),
    createAttempt: vi.fn(),
    listAttemptAnswers: vi.fn(),
    listStudentAttempts: vi.fn(),
    upsertExamAnswer: vi.fn(),
    finalizeAttempt: vi.fn(),
    replaceExamQuestions: vi.fn(),
    updateExam: vi.fn(),
    listExamAttempts: vi.fn(),
    listExamAnswers: vi.fn(),
  };
});

import { appRouter } from "./routers";
import {
  countExamAttempts,
  createAttempt,
  finalizeAttempt,
  getAttempt,
  getExamById,
  getUserSpecialtyIds,
  listAttemptAnswers,
  listExamQuestions,
  listExams,
  listStudentAttempts,
  replaceExamQuestions,
  updateExam,
  upsertExamAnswer,
} from "./db";

function ctx(
  role: "admin" | "mentor" | "student",
  id: number,
  ip = "10.0.5.10"
): TrpcContext {
  return {
    user: {
      id,
      openId: null,
      name: "Test",
      email: null,
      username: "u",
      passwordHash: null,
      sessionVersion: 0,
      status: "approved",
      loginMethod: "password",
      role,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: { protocol: "https", headers: {}, ip } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

const QUESTIONS = [
  {
    id: 11,
    examId: 1,
    position: 1,
    type: "single" as const,
    text: "len?",
    options: ["size", "len"],
    correct: [1],
    points: 2,
  },
  {
    id: 12,
    examId: 1,
    position: 2,
    type: "multiple" as const,
    text: "portlar",
    options: ["80", "443", "22"],
    correct: [0, 1],
    points: 1,
  },
];

let codeHash = "";
function exam(over: Record<string, unknown> = {}) {
  return {
    id: 1,
    title: "Final",
    description: null,
    specialtyId: 1,
    durationMin: 60,
    opensAt: null,
    closesAt: null,
    accessCodeHash: codeHash,
    status: "active",
    passPercent: 60,
    resultsMode: "manual",
    resultsVisible: false,
    shuffle: false,
    allowedIps: null,
    createdBy: 1,
    createdAt: new Date(),
    ...over,
  };
}

function attempt(over: Record<string, unknown> = {}) {
  return {
    id: 50,
    examId: 1,
    studentId: 7,
    startedAt: new Date(),
    deadlineAt: new Date(Date.now() + 30 * 60_000),
    submittedAt: null,
    score: null,
    status: "in_progress",
    questionOrder: [11, 12],
    optionOrder: { "11": [0, 1], "12": [0, 1, 2] },
    ip: null,
    ...over,
  };
}

describe("imtahan router", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    resetExamCodeGuard();
    codeHash ||= await hashPassword("otaq-2026");
    vi.mocked(getUserSpecialtyIds).mockResolvedValue([1]);
    vi.mocked(getExamById).mockResolvedValue(exam() as never);
    vi.mocked(listExamQuestions).mockResolvedValue(QUESTIONS as never);
    vi.mocked(countExamAttempts).mockResolvedValue(0);
    vi.mocked(getAttempt).mockResolvedValue(undefined);
    vi.mocked(listAttemptAnswers).mockResolvedValue([]);
    vi.mocked(finalizeAttempt).mockResolvedValue(true);
    vi.mocked(createAttempt).mockImplementation(
      async v => ({ id: 50, ...v }) as never
    );
  });

  it("elan olunmuş nəticə geri gizlədilmir (keçid faizi kilidi açılmasın)", async () => {
    vi.mocked(getExamById).mockResolvedValue(
      exam({ resultsVisible: true }) as never
    );
    await expect(
      appRouter
        .createCaller(ctx("admin", 1))
        .exams.setResultsVisible({ id: 1, visible: false })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(updateExam).not.toHaveBeenCalled();
  });

  it("cəhd varkən 'dərhal' rejimi 'elan' rejiminə qaytarılmır", async () => {
    vi.mocked(getExamById).mockResolvedValue(
      exam({ resultsMode: "immediate" }) as never
    );
    vi.mocked(countExamAttempts).mockResolvedValue(1);
    await expect(
      appRouter.createCaller(ctx("admin", 1)).exams.update({
        id: 1,
        title: "Final",
        durationMin: 60,
        passPercent: 60,
        resultsMode: "manual",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(updateExam).not.toHaveBeenCalled();
  });

  it("otaqdan kənardan cavab saxlanmır və suallar açılmır", async () => {
    vi.mocked(getExamById).mockResolvedValue(
      exam({ allowedIps: ["10.0.5.0/24"] }) as never
    );
    vi.mocked(getAttempt).mockResolvedValue(attempt() as never);
    const outside = appRouter.createCaller(ctx("student", 7, "8.8.8.8"));
    await expect(
      outside.exams.saveAnswer({
        examId: 1,
        questionId: 11,
        answer: { choices: [1] },
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(outside.exams.attempt({ examId: 1 })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(upsertExamAnswer).not.toHaveBeenCalled();
    await appRouter.createCaller(ctx("student", 7)).exams.saveAnswer({
      examId: 1,
      questionId: 11,
      answer: { choices: [1] },
    });
    expect(upsertExamAnswer).toHaveBeenCalledTimes(1);
  });

  it("tələbə qaralama və başqa ixtisasın imtahanını görmür", async () => {
    vi.mocked(getExamById).mockResolvedValue(
      exam({ status: "draft" }) as never
    );
    await expect(
      appRouter
        .createCaller(ctx("student", 7))
        .exams.start({ examId: 1, code: "otaq-2026" })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    vi.mocked(getExamById).mockResolvedValue(exam() as never);
    vi.mocked(getUserSpecialtyIds).mockResolvedValue([2]);
    await expect(
      appRouter
        .createCaller(ctx("student", 7))
        .exams.start({ examId: 1, code: "otaq-2026" })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("yanlış şifrə qalan cəhdi göstərir, 5 səhvdən sonra düzgün şifrə də bloklanır", async () => {
    const caller = appRouter.createCaller(ctx("student", 7));
    await expect(
      caller.exams.start({ examId: 1, code: "yanlis" })
    ).rejects.toMatchObject({
      code: "UNAUTHORIZED",
      message: expect.stringContaining("qalan cəhd: 4"),
    });
    for (let i = 0; i < 4; i++)
      await caller.exams.start({ examId: 1, code: "yanlis" }).catch(() => {});
    await expect(
      caller.exams.start({ examId: 1, code: "otaq-2026" })
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(createAttempt).not.toHaveBeenCalled();
  });

  it("eyni anda göndərilən yanlış şifrələr də 5 cəhddən sonra dayanır", async () => {
    const caller = appRouter.createCaller(ctx("student", 7));
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, () =>
        caller.exams.start({ examId: 1, code: "yanlis" })
      )
    );
    const codes = results.map(r =>
      r.status === "rejected" ? r.reason.code : "OK"
    );
    expect(codes.filter(c => c === "UNAUTHORIZED")).toHaveLength(5);
    expect(codes.filter(c => c === "TOO_MANY_REQUESTS")).toHaveLength(7);
  });

  it("düzgün şifrə cəhd açır; son vaxt ümumi bitmə saatını keçmir", async () => {
    const closesAt = new Date(Date.now() + 10 * 60_000);
    vi.mocked(getExamById).mockResolvedValue(exam({ closesAt }) as never);
    const r = await appRouter
      .createCaller(ctx("student", 7))
      .exams.start({ examId: 1, code: " otaq-2026 " });
    expect(r.resumed).toBe(false);
    expect(new Date(r.deadlineAt).getTime()).toBe(closesAt.getTime());
    expect(vi.mocked(createAttempt).mock.calls[0][0]).toMatchObject({
      examId: 1,
      studentId: 7,
      ip: "10.0.5.10",
    });
  });

  it("IP məhdudiyyəti otaqdan kənarda başlamağa icazə vermir", async () => {
    vi.mocked(getExamById).mockResolvedValue(
      exam({ allowedIps: ["10.0.5.0/24"] }) as never
    );
    await expect(
      appRouter
        .createCaller(ctx("student", 7, "88.1.2.3"))
        .exams.start({ examId: 1, code: "otaq-2026" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      appRouter
        .createCaller(ctx("student", 7, "10.0.5.99"))
        .exams.start({ examId: 1, code: "otaq-2026" })
    ).resolves.toMatchObject({ resumed: false });
  });

  it("ikinci cəhd yoxdur; davam edən cəhd şifrəsiz qaytarılır", async () => {
    vi.mocked(getAttempt).mockResolvedValue(attempt() as never);
    await expect(
      appRouter
        .createCaller(ctx("student", 7))
        .exams.start({ examId: 1, code: "" })
    ).resolves.toMatchObject({ attemptId: 50, resumed: true });
    vi.mocked(getAttempt).mockResolvedValue(
      attempt({ status: "finished" }) as never
    );
    await expect(
      appRouter
        .createCaller(ctx("student", 7))
        .exams.start({ examId: 1, code: "otaq-2026" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("tələbəyə gedən suallarda düzgün cavab yoxdur", async () => {
    vi.mocked(getAttempt).mockResolvedValue(attempt() as never);
    const r = await appRouter
      .createCaller(ctx("student", 7))
      .exams.attempt({ examId: 1 });
    expect(r.questions).toHaveLength(2);
    expect(JSON.stringify(r)).not.toContain("correct");
    expect(JSON.stringify(r)).not.toContain("accessCodeHash");
  });

  it("vaxt bitəndən sonra cavab saxlanılmır, cəhd bağlanır", async () => {
    vi.mocked(getAttempt).mockResolvedValue(
      attempt({ deadlineAt: new Date(Date.now() - 60_000) }) as never
    );
    await expect(
      appRouter.createCaller(ctx("student", 7)).exams.saveAnswer({
        examId: 1,
        questionId: 11,
        answer: { choices: [1] },
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(upsertExamAnswer).not.toHaveBeenCalled();
    expect(finalizeAttempt).toHaveBeenCalledWith(
      50,
      expect.objectContaining({ score: 0 })
    );
  });

  it("cavab saxlanılır; yanlış variant rədd edilir", async () => {
    vi.mocked(getAttempt).mockResolvedValue(attempt() as never);
    const caller = appRouter.createCaller(ctx("student", 7));
    await caller.exams.saveAnswer({
      examId: 1,
      questionId: 11,
      answer: { choices: [1] },
    });
    expect(upsertExamAnswer).toHaveBeenCalledWith(50, 11, { choices: [1] });
    await expect(
      caller.exams.saveAnswer({
        examId: 1,
        questionId: 11,
        answer: { choices: [9] },
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("təhvil: avtomatik qiymətləndirmə; dərhal rejimində nəticə qaytarılır", async () => {
    const finishedAttempt = attempt({ status: "finished", score: 2 });
    vi.mocked(getAttempt)
      .mockResolvedValueOnce(attempt() as never)
      .mockResolvedValue(finishedAttempt as never);
    vi.mocked(listAttemptAnswers).mockResolvedValue([
      {
        id: 1,
        attemptId: 50,
        questionId: 11,
        answer: { choices: [1] },
        isCorrect: null,
        points: null,
        updatedAt: new Date(),
      },
      {
        id: 2,
        attemptId: 50,
        questionId: 12,
        answer: { choices: [0] },
        isCorrect: null,
        points: null,
        updatedAt: new Date(),
      },
    ]);
    vi.mocked(getExamById).mockResolvedValue(
      exam({ resultsMode: "immediate" }) as never
    );
    const r = await appRouter
      .createCaller(ctx("student", 7))
      .exams.submit({ examId: 1 });
    expect(finalizeAttempt).toHaveBeenCalledWith(
      50,
      expect.objectContaining({ score: 2 })
    );
    expect(r.result).toEqual({
      score: 2,
      maxScore: 3,
      percent: 66.7,
      passed: true,
    });
  });

  it("manual rejimdə nəticə elandan əvvəl gizlidir, sonra 'faiz (bal) — keçdi' görünür", async () => {
    const row = (over: Record<string, unknown>) => ({
      ...exam(over),
      questionCount: 2,
      maxScore: 30,
      attemptCount: 1,
      hasAccessCode: true,
    });
    vi.mocked(listStudentAttempts).mockResolvedValue([
      attempt({ status: "finished", score: 22 }),
    ] as never);
    vi.mocked(listExams).mockResolvedValue([row({})] as never);
    const hidden = await appRouter.createCaller(ctx("student", 7)).exams.list();
    expect(hidden.exams[0].attempt?.result).toBeNull();
    vi.mocked(listExams).mockResolvedValue([
      row({ resultsVisible: true }),
    ] as never);
    const shown = await appRouter.createCaller(ctx("student", 7)).exams.list();
    expect(shown.exams[0].attempt?.result).toEqual({
      score: 22,
      maxScore: 30,
      percent: 73.3,
      passed: true,
    });
  });

  it("bitmiş cəhddə tələbəyə sual və düzgün cavab göndərilmir", async () => {
    vi.mocked(getExamById).mockResolvedValue(
      exam({ resultsMode: "immediate" }) as never
    );
    vi.mocked(getAttempt).mockResolvedValue(
      attempt({ status: "finished", score: 1 }) as never
    );
    const r = await appRouter
      .createCaller(ctx("student", 7))
      .exams.attempt({ examId: 1 });
    expect(r.questions).toEqual([]);
    expect(JSON.stringify(r)).not.toContain("correct");
    expect(r.result).toMatchObject({ percent: 33.3, passed: false });
  });

  it("keçid faizi elandan sonra və dərhal rejimində cəhddən sonra dəyişmir", async () => {
    const caller = appRouter.createCaller(ctx("mentor", 3));
    const meta = { id: 1, title: "Final", durationMin: 60, passPercent: 50 };
    vi.mocked(countExamAttempts).mockResolvedValue(4);
    vi.mocked(getExamById).mockResolvedValue(
      exam({ resultsVisible: true }) as never
    );
    await expect(caller.exams.update(meta)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    vi.mocked(getExamById).mockResolvedValue(
      exam({ resultsMode: "immediate" }) as never
    );
    await expect(caller.exams.update(meta)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    // manual rejimdən "dərhal"a keçib eyni anda faizi dəyişmək də olmaz
    vi.mocked(getExamById).mockResolvedValue(exam() as never);
    await expect(
      caller.exams.update({ ...meta, resultsMode: "immediate" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    // elandan əvvəl manual rejimdə dəyişmək olar
    await expect(caller.exams.update(meta)).resolves.toEqual({ success: true });
    expect(updateExam).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ passPercent: 50 })
    );
  });

  it("keçid faizi məcburidir", async () => {
    await expect(
      appRouter
        .createCaller(ctx("mentor", 3))
        .exams.create({ title: "Final", durationMin: 60 } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("mentor nəticələri: faiz, keçdi/kəsildi və xülasə", async () => {
    const { listExamAttempts, listExamAnswers } = await import("./db");
    vi.mocked(listExamAttempts).mockResolvedValue([
      {
        ...attempt({ id: 1, status: "finished", score: 3 }),
        studentName: "A",
        studentUsername: "a",
      },
      {
        ...attempt({ id: 2, status: "finished", score: 1 }),
        studentName: "B",
        studentUsername: "b",
      },
      { ...attempt({ id: 3 }), studentName: "C", studentUsername: "c" },
    ] as never);
    vi.mocked(listExamAnswers).mockResolvedValue([]);
    const r = await appRouter
      .createCaller(ctx("mentor", 3))
      .exams.results({ id: 1 });
    expect(r.attempts.map(a => a.result?.passed ?? null)).toEqual([
      true,
      false,
      null,
    ]);
    expect(r.summary).toMatchObject({
      attempts: 3,
      finished: 2,
      inProgress: 1,
      passed: 1,
      failed: 1,
      passRate: 50,
      averagePercent: 66.7,
      highestPercent: 100,
      lowestPercent: 33.3,
    });
  });

  it("başqa ixtisasın mentoru imtahanı idarə edə bilməz; şifrə hash'i qaytarılmır", async () => {
    vi.mocked(getUserSpecialtyIds).mockResolvedValue([2]);
    await expect(
      appRouter.createCaller(ctx("mentor", 3)).exams.get({ id: 1 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    vi.mocked(getUserSpecialtyIds).mockResolvedValue([1]);
    const r = await appRouter
      .createCaller(ctx("mentor", 3))
      .exams.get({ id: 1 });
    expect(r.exam).not.toHaveProperty("accessCodeHash");
    expect(r.exam.hasAccessCode).toBe(true);
    expect(r.maxScore).toBe(3);
  });

  it("aktivləşdirmə üçün şifrə və sual lazımdır; cəhd varsa suallar dəyişmir", async () => {
    const caller = appRouter.createCaller(ctx("mentor", 3));
    vi.mocked(getExamById).mockResolvedValue(
      exam({ accessCodeHash: null, status: "draft" }) as never
    );
    await expect(
      caller.exams.setStatus({ id: 1, status: "active" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    vi.mocked(getExamById).mockResolvedValue(
      exam({ status: "draft" }) as never
    );
    vi.mocked(listExamQuestions).mockResolvedValue([]);
    await expect(
      caller.exams.setStatus({ id: 1, status: "active" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    vi.mocked(countExamAttempts).mockResolvedValue(3);
    await expect(
      caller.exams.replaceQuestions({
        id: 1,
        questions: [
          { type: "single", text: "x", options: ["a", "b"], correct: [0] },
        ],
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(replaceExamQuestions).not.toHaveBeenCalled();
  });

  it("şifrə hash kimi saxlanılır", async () => {
    await appRouter
      .createCaller(ctx("mentor", 3))
      .exams.setAccessCode({ id: 1, code: "otaq-2026" });
    const saved = vi.mocked(updateExam).mock.calls[0][1]
      .accessCodeHash as string;
    expect(saved).not.toContain("otaq-2026");
    expect(saved.startsWith("$2")).toBe(true);
  });
});
