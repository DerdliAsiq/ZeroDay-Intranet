// Dərsi telefon və ya kompüter təqviminə əlavə etmək üçün .ics mətni (RFC 5545).
// shortcut: uzun sətirlər 75 baytdan bölünmür; hansısa təqvim qəbul etməsə, bölmək lazımdır.
export function lessonIcs(
  lesson: {
    id: number;
    title: string;
    instructor: string;
    room: string | null;
    startsAt: Date | string;
    endsAt: Date | string;
  },
  now = new Date()
) {
  const time = (value: Date | string) =>
    new Date(value).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const text = (value: string) =>
    value.replace(/[\;,]/g, "\\$&").replace(/\r\n|\r|\n/g, "\\n");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ZeroDay//Intranet//AZ",
    "BEGIN:VEVENT",
    `UID:lesson-${lesson.id}@zeroday`,
    `DTSTAMP:${time(now)}`,
    `DTSTART:${time(lesson.startsAt)}`,
    `DTEND:${time(lesson.endsAt)}`,
    `SUMMARY:${text(lesson.title)}`,
    `LOCATION:${text(lesson.room || "Onlayn")}`,
    `DESCRIPTION:${text(lesson.instructor)}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
