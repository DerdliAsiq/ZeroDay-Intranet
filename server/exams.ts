import { randomInt } from "node:crypto";
import { BlockList, isIP } from "node:net";
import { z } from "zod";
import type { ExamAnswerValue } from "../drizzle/schema";

// Bazaya baxmadan test edilə bilən imtahan məntiqi: sual doğrulama, qarışdırma,
// tələbəyə göstərilən görünüş (düzgün cavabsız), cavab doğrulama, qiymətləndirmə, nəticə.
// İmtahanda yalnız test sualları var: tək seçimli (single) və çox seçimli (multiple) — hər biri
// 5 variantlı (A–E) — və Doğru/Yanlış (true_false).

export const MAX_QUESTIONS = 300;
export const CHOICE_OPTION_COUNT = 5;
export const TRUE_FALSE_OPTIONS = ["Doğru", "Yanlış"];

export type QuestionType = "single" | "multiple" | "true_false";

export type QuestionInput = {
  type: QuestionType;
  text: string;
  options: string[];
  correct: number[];
  points?: number;
};

export type StoredQuestion = {
  id: number;
  type: QuestionType;
  text: string;
  options: string[];
  correct: number[];
  points: number;
};

export const questionInputSchema = z.object({
  type: z.enum(["single", "multiple", "true_false"]),
  text: z.string().trim().min(1).max(5000),
  options: z.array(z.string().trim().min(1).max(1000)).max(20),
  correct: z.array(z.number().int().min(0)).max(20),
  points: z.number().int().min(0).max(100).optional(),
});

// Sualı normallaşdırır; səhv varsa insan oxuya biləcək mesaj qaytarır.
export function normalizeQuestion(q: QuestionInput): { ok: true; value: Omit<StoredQuestion, "id"> } | { ok: false; error: string } {
  const points = q.points ?? 1;
  const correct = Array.from(new Set(q.correct ?? [])).sort((a, b) => a - b);
  if (q.type === "true_false") {
    // Variantlar sabitdir: 0 = Doğru, 1 = Yanlış.
    if (correct.length !== 1 || correct[0] > 1) return { ok: false, error: "Doğru/Yanlış sualında cavab Doğru və ya Yanlış olmalıdır" };
    return { ok: true, value: { type: "true_false", text: q.text, options: TRUE_FALSE_OPTIONS.slice(), correct, points } };
  }
  const options = q.options ?? [];
  if (options.length !== CHOICE_OPTION_COUNT) return { ok: false, error: `${CHOICE_OPTION_COUNT} variant (A–E) olmalıdır, ${options.length} tapıldı` };
  if (correct.length === 0) return { ok: false, error: "Düzgün variant göstərilməyib" };
  if (correct.some((i) => i < 0 || i >= options.length)) return { ok: false, error: "Düzgün variant mövcud deyil" };
  if (q.type === "single" && correct.length !== 1) return { ok: false, error: "Tək seçimli sualda yalnız 1 düzgün variant olmalıdır" };
  return { ok: true, value: { type: q.type, text: q.text, options, correct, points } };
}

function shuffle<T>(items: T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function buildAttemptOrder(questions: Pick<StoredQuestion, "id" | "options">[], doShuffle: boolean) {
  const ids = questions.map((q) => q.id);
  const optionOrder: Record<string, number[]> = {};
  for (const q of questions) {
    const idx = q.options.map((_, i) => i);
    optionOrder[String(q.id)] = doShuffle ? shuffle(idx) : idx;
  }
  return { questionOrder: doShuffle ? shuffle(ids) : ids, optionOrder };
}

export type PresentedQuestion = {
  id: number;
  type: QuestionType;
  text: string;
  points: number;
  options: { index: number; text: string }[];
};

// Tələbəyə gedən görünüş. "correct" sahəsi BURADA OLMAMALIDIR.
export function presentQuestions(
  questions: StoredQuestion[],
  attempt: { questionOrder: number[]; optionOrder: Record<string, number[]> },
): PresentedQuestion[] {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const ordered = attempt.questionOrder.map((id) => byId.get(id)).filter((q): q is StoredQuestion => !!q);
  // Cəhd başlayandan sonra sual dəyişmir, amma ehtiyat üçün sırada olmayanları sona qoy.
  for (const q of questions) if (!attempt.questionOrder.includes(q.id)) ordered.push(q);
  return ordered.map((q) => {
    const order = attempt.optionOrder[String(q.id)] ?? q.options.map((_, i) => i);
    return {
      id: q.id,
      type: q.type,
      text: q.text,
      points: q.points,
      options: order.filter((i) => i < q.options.length).map((i) => ({ index: i, text: q.options[i] })),
    };
  });
}

export function normalizeAnswer(
  q: Pick<StoredQuestion, "type" | "options">,
  input: { choices?: number[] },
): { ok: true; value: ExamAnswerValue } | { ok: false; error: string } {
  const choices = Array.from(new Set(input.choices ?? []));
  if (choices.some((c) => !Number.isInteger(c) || c < 0 || c >= q.options.length)) return { ok: false, error: "Variant yanlışdır" };
  if (q.type !== "multiple" && choices.length > 1) return { ok: false, error: "Yalnız bir variant seçilə bilər" };
  return { ok: true, value: { choices: choices.sort((a, b) => a - b) } };
}

// Çox seçimli sualda bal yalnız tam uyğunluqda verilir (yarımçıq düzgün = 0).
export function gradeAttempt(questions: StoredQuestion[], answers: { questionId: number; answer: ExamAnswerValue }[]) {
  const byQuestion = new Map(answers.map((a) => [a.questionId, a.answer]));
  let score = 0;
  const graded = questions.map((q) => {
    const chosen = Array.from(new Set(byQuestion.get(q.id)?.choices ?? [])).sort((x, y) => x - y);
    const correct = q.correct.slice().sort((x, y) => x - y);
    const ok = chosen.length > 0 && chosen.length === correct.length && chosen.every((c, i) => c === correct[i]);
    if (ok) score += q.points;
    return { questionId: q.id, isCorrect: ok, points: ok ? q.points : 0 };
  });
  return { score, graded };
}

export function maxScore(questions: Pick<StoredQuestion, "points">[]) {
  return questions.reduce((s, q) => s + q.points, 0);
}

export type ExamResult = { score: number; maxScore: number; percent: number; passed: boolean };

// Faiz bir onluq rəqəmlə göstərilir; keçid isə yuvarlaqlaşdırmadan, tam ədədlərlə yoxlanılır
// (59.96% ekranda "60.0%" görünsə də 60% keçid faizindən keçmiş sayılmır).
export function computeResult(score: number, max: number, passPercent: number): ExamResult | null {
  if (max <= 0) return null;
  return {
    score,
    maxScore: max,
    percent: Math.round((score * 1000) / max) / 10,
    passed: score * 100 >= passPercent * max,
  };
}

// Tələbə nəticəni nə vaxt görür: "immediate" rejimində bitirən kimi, "manual"-da mentor elan edəndə.
export function studentCanSeeResult(
  exam: { resultsMode: "immediate" | "manual"; resultsVisible: boolean },
  attempt: { status: "in_progress" | "finished" },
) {
  return attempt.status === "finished" && (exam.resultsMode === "immediate" || exam.resultsVisible);
}

// Keçid faizi tələbəyə elan olunmuş nəticəni dəyişməsin: manual rejimdə elandan sonra,
// immediate rejimdə ilk cəhddən sonra kilidlənir.
export function passPercentLocked(
  exam: { resultsMode: "immediate" | "manual"; resultsVisible: boolean },
  attemptCount: number,
) {
  return exam.resultsVisible || (exam.resultsMode === "immediate" && attemptCount > 0);
}

export function computeDeadline(now: Date, durationMin: number, closesAt: Date | null) {
  const byDuration = now.getTime() + durationMin * 60_000;
  return new Date(closesAt ? Math.min(byDuration, closesAt.getTime()) : byDuration);
}

function stripMapped(ip: string) {
  return ip.startsWith("::ffff:") && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip;
}

// "1.2.3.4", "10.0.0.0/24", "2001:db8::/48" qəbul edir. Səhv qayda varsa mesaj qaytarır.
export function parseIpRules(rules: string[]): { ok: true; list: BlockList } | { ok: false; error: string } {
  const list = new BlockList();
  for (const raw of rules) {
    const rule = raw.trim();
    if (!rule) continue;
    const [addr, prefixStr] = rule.split("/");
    const family = isIP(addr);
    if (!family) return { ok: false, error: `Yanlış IP: ${rule}` };
    const type = family === 4 ? "ipv4" : "ipv6";
    if (prefixStr === undefined) {
      list.addAddress(addr, type);
    } else {
      const prefix = Number(prefixStr);
      const max = family === 4 ? 32 : 128;
      if (!Number.isInteger(prefix) || prefix < 0 || prefix > max) return { ok: false, error: `Yanlış şəbəkə: ${rule}` };
      list.addSubnet(addr, prefix, type);
    }
  }
  return { ok: true, list };
}

export function ipAllowed(ip: string | undefined, rules: string[] | null | undefined): boolean {
  const active = (rules ?? []).map((r) => r.trim()).filter(Boolean);
  if (active.length === 0) return true;
  if (!ip) return false;
  const parsed = parseIpRules(active);
  if (!parsed.ok) return false;
  const addr = stripMapped(ip);
  const family = isIP(addr);
  if (!family) return false;
  return parsed.list.check(addr, family === 4 ? "ipv4" : "ipv6");
}
