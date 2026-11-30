// İmtahan şifrəsinin təxmin edilməsinə qarşı: hər tələbə + imtahan üçün 5 səhv cəhddən sonra
// 15 dəqiqə blok. Yaddaşda saxlanılır (tək proses); server yenidən başlasa sayğac sıfırlanır.
export const EXAM_CODE_MAX_FAILURES = 5;
export const EXAM_CODE_LOCK_MS = 15 * 60 * 1000;

type Entry = { failures: number; lockedUntil: number };
const entries = new Map<string, Entry>();

const keyOf = (examId: number, userId: number) => `${examId}:${userId}`;

export function examCodeLockRemainingMs(examId: number, userId: number, now = Date.now()): number {
  const e = entries.get(keyOf(examId, userId));
  if (!e || e.lockedUntil <= now) return 0;
  return e.lockedUntil - now;
}

export function recordExamCodeFailure(examId: number, userId: number, now = Date.now()): number {
  const key = keyOf(examId, userId);
  const e = entries.get(key) ?? { failures: 0, lockedUntil: 0 };
  if (e.lockedUntil && e.lockedUntil <= now) {
    e.failures = 0;
    e.lockedUntil = 0;
  }
  e.failures += 1;
  if (e.failures >= EXAM_CODE_MAX_FAILURES) e.lockedUntil = now + EXAM_CODE_LOCK_MS;
  entries.set(key, e);
  return Math.max(0, EXAM_CODE_MAX_FAILURES - e.failures);
}

export function clearExamCodeFailures(examId: number, userId: number) {
  entries.delete(keyOf(examId, userId));
}

export function resetExamCodeGuard() {
  entries.clear();
}
