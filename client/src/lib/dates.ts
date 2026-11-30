// datetime-local dəyəri saat dilimsizdir; server (UTC) səhv yozmasın deyə brauzerin yerli
// saatı ilə çevirib UTC ISO göndəririk. Boş/yanlışdırsa olduğu kimi qaytar.
export function localInputToIso(value: string): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toISOString();
}

// Date → datetime-local sahəsi üçün "YYYY-MM-DDTHH:mm" (yerli saat).
export function dateToLocalInput(value: Date | string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatDateTime(value: Date | string | null | undefined): string {
  return value ? new Date(value).toLocaleString("az-AZ", { dateStyle: "short", timeStyle: "short" }) : "—";
}
