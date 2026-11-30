import { beforeEach, describe, expect, it } from "vitest";
import {
  EXAM_CODE_LOCK_MS,
  clearExamCodeFailures,
  examCodeLockRemainingMs,
  recordExamCodeFailure,
  resetExamCodeGuard,
} from "./_core/examCodeGuard";
import {
  buildAttemptOrder,
  computeDeadline,
  computeResult,
  gradeAttempt,
  ipAllowed,
  normalizeAnswer,
  normalizeQuestion,
  parseIpRules,
  passPercentLocked,
  presentQuestions,
  questionInputSchema,
  studentCanSeeResult,
  type StoredQuestion,
} from "./exams";

const qs: StoredQuestion[] = [
  { id: 1, type: "single", text: "len?", options: ["size", "len", "count", "length", "sizeof"], correct: [1], points: 2 },
  { id: 2, type: "multiple", text: "portlar", options: ["80", "443", "22", "21", "3306"], correct: [0, 1], points: 3 },
  { id: 3, type: "true_false", text: "HTTPS 443", options: ["Doğru", "Yanlış"], correct: [0], points: 1 },
];
const FIVE = ["a", "b", "c", "d", "e"];

describe("sual doğrulama", () => {
  it("yalnız test sualları: açıq sual tipi qəbul edilmir", () => {
    expect(questionInputSchema.safeParse({ type: "text", text: "izah et", options: [], correct: [] }).success).toBe(false);
  });

  it("tək/çox seçimli sualda düz 5 variant; düzgün cavabsız sual rədd edilir", () => {
    expect(normalizeQuestion({ type: "single", text: "x", options: ["a", "b", "c", "d"], correct: [0] }).ok).toBe(false);
    expect(normalizeQuestion({ type: "multiple", text: "x", options: [...FIVE, "f"], correct: [0] }).ok).toBe(false);
    expect(normalizeQuestion({ type: "single", text: "x", options: FIVE, correct: [] }).ok).toBe(false);
    expect(normalizeQuestion({ type: "single", text: "x", options: FIVE, correct: [0, 1] }).ok).toBe(false);
    expect(normalizeQuestion({ type: "multiple", text: "x", options: FIVE, correct: [5] }).ok).toBe(false);
  });

  it("standart bal 1-dir, düzgün indekslər sıralanır", () => {
    const r = normalizeQuestion({ type: "multiple", text: "x", options: FIVE, correct: [2, 0, 2] });
    expect(r).toEqual({ ok: true, value: { type: "multiple", text: "x", options: FIVE, correct: [0, 2], points: 1 } });
  });

  it("Doğru/Yanlış: variantlar sabitdir, cavab yalnız Doğru (0) və ya Yanlış (1)", () => {
    expect(normalizeQuestion({ type: "true_false", text: "x", options: ["boş", "şey", "c"], correct: [1] }))
      .toEqual({ ok: true, value: { type: "true_false", text: "x", options: ["Doğru", "Yanlış"], correct: [1], points: 1 } });
    expect(normalizeQuestion({ type: "true_false", text: "x", options: [], correct: [2] }).ok).toBe(false);
    expect(normalizeQuestion({ type: "true_false", text: "x", options: [], correct: [0, 1] }).ok).toBe(false);
  });
});

describe("tələbə görünüşü", () => {
  it("düzgün cavabı heç vaxt göndərmir və cəhdin sırasını saxlayır", () => {
    const view = presentQuestions(qs, { questionOrder: [2, 3, 1], optionOrder: { "1": [2, 0, 1, 4, 3], "2": [1, 0, 2, 3, 4], "3": [0, 1] } });
    expect(JSON.stringify(view)).not.toContain("correct");
    expect(view.map((q) => q.id)).toEqual([2, 3, 1]);
    expect(view[2].options.slice(0, 3)).toEqual([{ index: 2, text: "count" }, { index: 0, text: "size" }, { index: 1, text: "len" }]);
    expect(view[1].options).toEqual([{ index: 0, text: "Doğru" }, { index: 1, text: "Yanlış" }]);
  });

  it("qarışdırma bütün sualları və variantları saxlayır", () => {
    const order = buildAttemptOrder(qs, true);
    expect([...order.questionOrder].sort()).toEqual([1, 2, 3]);
    expect([...order.optionOrder["2"]].sort()).toEqual([0, 1, 2, 3, 4]);
    expect(buildAttemptOrder(qs, false).questionOrder).toEqual([1, 2, 3]);
  });
});

describe("cavab doğrulama", () => {
  it("mövcud olmayan variantı və tək seçimdə çoxlu seçimi rədd edir", () => {
    expect(normalizeAnswer(qs[0], { choices: [7] }).ok).toBe(false);
    expect(normalizeAnswer(qs[0], { choices: [0, 1] }).ok).toBe(false);
    expect(normalizeAnswer(qs[1], { choices: [1, 0, 1] })).toEqual({ ok: true, value: { choices: [0, 1] } });
    expect(normalizeAnswer(qs[0], { choices: [] })).toEqual({ ok: true, value: { choices: [] } });
    expect(normalizeAnswer(qs[2], { choices: [0, 1] }).ok).toBe(false);
    expect(normalizeAnswer(qs[2], { choices: [2] }).ok).toBe(false);
  });
});

describe("qiymətləndirmə", () => {
  it("çox seçimdə yalnız tam uyğunluq bal verir; cavabsız sual 0 bal", () => {
    const r = gradeAttempt(qs, [{ questionId: 1, answer: { choices: [1] } }, { questionId: 2, answer: { choices: [0] } }]);
    expect(r.score).toBe(2);
    expect(r.graded).toEqual([
      { questionId: 1, isCorrect: true, points: 2 },
      { questionId: 2, isCorrect: false, points: 0 },
      { questionId: 3, isCorrect: false, points: 0 },
    ]);
    expect(gradeAttempt(qs, []).score).toBe(0);
    expect(gradeAttempt(qs, [{ questionId: 2, answer: { choices: [1, 0] } }]).score).toBe(3);
    expect(gradeAttempt(qs, [{ questionId: 3, answer: { choices: [0] } }]).score).toBe(1);
    expect(gradeAttempt(qs, [{ questionId: 3, answer: { choices: [1] } }]).score).toBe(0);
  });
});

describe("faizlə nəticə", () => {
  it("faiz bir onluq rəqəmlə: 22/30 = 73.3%", () => {
    expect(computeResult(22, 30, 60)).toEqual({ score: 22, maxScore: 30, percent: 73.3, passed: true });
    expect(computeResult(0, 30, 60)).toMatchObject({ percent: 0, passed: false });
    expect(computeResult(30, 30, 100)).toMatchObject({ percent: 100, passed: true });
  });

  it("sərhəd: tam 60% keçir, 60.0% görünən 59.96% keçmir", () => {
    expect(computeResult(3, 5, 60)?.passed).toBe(true);
    const almost = computeResult(1499, 2500, 60)!; // 59.96%
    expect(almost.percent).toBe(60);
    expect(almost.passed).toBe(false);
  });

  it("maksimum bal 0 olduqda nəticə yoxdur", () => {
    expect(computeResult(0, 0, 50)).toBeNull();
  });

  it("dərhal rejimində bitirən kimi, manual rejimdə yalnız elandan sonra görünür", () => {
    const finished = { status: "finished" as const };
    const running = { status: "in_progress" as const };
    expect(studentCanSeeResult({ resultsMode: "immediate", resultsVisible: false }, finished)).toBe(true);
    expect(studentCanSeeResult({ resultsMode: "immediate", resultsVisible: false }, running)).toBe(false);
    expect(studentCanSeeResult({ resultsMode: "manual", resultsVisible: false }, finished)).toBe(false);
    expect(studentCanSeeResult({ resultsMode: "manual", resultsVisible: true }, finished)).toBe(true);
  });

  it("keçid faizi: manual-da elandan sonra, dərhal rejimində ilk cəhddən sonra kilidlənir", () => {
    expect(passPercentLocked({ resultsMode: "manual", resultsVisible: false }, 10)).toBe(false);
    expect(passPercentLocked({ resultsMode: "manual", resultsVisible: true }, 10)).toBe(true);
    expect(passPercentLocked({ resultsMode: "immediate", resultsVisible: false }, 0)).toBe(false);
    expect(passPercentLocked({ resultsMode: "immediate", resultsVisible: false }, 1)).toBe(true);
  });
});

describe("vaxt və IP", () => {
  it("son vaxt müddət və ümumi bitmə saatının kiçiyidir", () => {
    const now = new Date("2026-12-01T10:00:00Z");
    expect(computeDeadline(now, 60, null).toISOString()).toBe("2026-12-01T11:00:00.000Z");
    expect(computeDeadline(now, 60, new Date("2026-12-01T10:30:00Z")).toISOString()).toBe("2026-12-01T10:30:00.000Z");
  });

  it("IP qaydaları: tək ünvan, CIDR, IPv4-mapped IPv6, boş = hər yer", () => {
    expect(ipAllowed("1.2.3.4", null)).toBe(true);
    expect(ipAllowed("1.2.3.4", ["1.2.3.4"])).toBe(true);
    expect(ipAllowed("10.0.5.77", ["10.0.5.0/24"])).toBe(true);
    expect(ipAllowed("::ffff:10.0.5.77", ["10.0.5.0/24"])).toBe(true);
    expect(ipAllowed("10.0.6.1", ["10.0.5.0/24"])).toBe(false);
    expect(ipAllowed(undefined, ["10.0.5.0/24"])).toBe(false);
    expect(parseIpRules(["10.0.0.0/33"]).ok).toBe(false);
    expect(parseIpRules(["salam"]).ok).toBe(false);
  });
});

describe("imtahan şifrəsi bloku", () => {
  beforeEach(() => resetExamCodeGuard());

  it("5 səhvdən sonra 15 dəqiqə bloklayır, sonra açılır", () => {
    const t = 1_000_000;
    for (let i = 0; i < 4; i++) recordExamCodeFailure(1, 7, t);
    expect(examCodeLockRemainingMs(1, 7, t)).toBe(0);
    expect(recordExamCodeFailure(1, 7, t)).toBe(0);
    expect(examCodeLockRemainingMs(1, 7, t)).toBe(EXAM_CODE_LOCK_MS);
    expect(examCodeLockRemainingMs(2, 7, t)).toBe(0); // başqa imtahan təsirlənmir
    expect(examCodeLockRemainingMs(1, 7, t + EXAM_CODE_LOCK_MS)).toBe(0);
    clearExamCodeFailures(1, 7);
    expect(recordExamCodeFailure(1, 7, t)).toBe(4);
  });
});
