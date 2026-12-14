// datetime-local dəyəri saat dilimsizdir; server (UTC) səhv yozmasın deyə brauzerin yerli
// saatı ilə çevirib UTC ISO göndəririk. Boş/yanlışdırsa olduğu kimi qaytar.
export function localInputToIso(value: string): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toISOString();
}

// Date → datetime-local sahəsi üçün "YYYY-MM-DDTHH:mm" (yerli saat).
export function dateToLocalInput(
  value: Date | string | null | undefined
): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatDateTime(
  value: Date | string | null | undefined
): string {
  return value
    ? new Date(value).toLocaleString("az-AZ", {
        dateStyle: "short",
        timeStyle: "short",
      })
    : "—";
}

// Son tarix üçün qısa, rəngli status: "3 gün qaldı", "5 saat qaldı", "Müddət bitib".
export function deadlineInfo(
  due: Date | string | null | undefined,
  now = Date.now()
): { label: string; tone: "green" | "amber" | "red" } | null {
  if (!due) return null;
  const diff = new Date(due).getTime() - now;
  if (Number.isNaN(diff)) return null;
  if (diff <= 0) return { label: "Müddət bitib", tone: "red" };
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60)
    return { label: `${Math.max(1, minutes)} dəqiqə qaldı`, tone: "red" };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { label: `${hours} saat qaldı`, tone: "amber" };
  const days = Math.floor(hours / 24);
  return { label: `${days} gün qaldı`, tone: days <= 2 ? "amber" : "green" };
}

// Dərsləri ayırır: endsAt keçibsə "past" (ən yenisi birinci), davam edən dərs hələ "upcoming" sayılır.
export function splitLessons<T extends { endsAt: Date | string }>(
  lessons: T[],
  now = Date.now()
) {
  const upcoming: T[] = [];
  const past: T[] = [];
  for (const l of lessons) {
    if (new Date(l.endsAt).getTime() > now) upcoming.push(l);
    else past.unshift(l);
  }
  return { upcoming, past };
}

export function formatTime(value: Date | string | null | undefined): string {
  return value
    ? new Date(value).toLocaleTimeString("az-AZ", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
}

// İmtahanda qalan vaxt server saatına görə: serverNow cavab gələn anda (receivedAt) götürülüb,
// ona görə brauzer saatının səhv olması nəticəyə təsir etmir.
export function remainingMs(
  deadlineAt: Date | string,
  serverNow: Date | string,
  receivedAt: number,
  now: number
): number {
  return (
    new Date(deadlineAt).getTime() -
    new Date(serverNow).getTime() -
    Math.max(0, now - receivedAt)
  );
}
