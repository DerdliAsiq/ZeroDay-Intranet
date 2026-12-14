import { Badge, SkeletonLines } from "@/components/Panel";
import { formatDateTime } from "@/lib/dates";
import { trpc } from "@/lib/trpc";

// Tələbənin irəliləyişi. studentId verilməsə, istifadəçinin özü.
export default function ProgressSummary({ studentId }: { studentId?: number }) {
  const query = trpc.students.progress.useQuery(
    studentId ? { studentId } : undefined
  );
  if (query.isError)
    return <p className="mt-3 text-sm text-rose-600">{query.error.message}</p>;
  if (!query.data) return <SkeletonLines />;

  const { work, missed, attendance } = query.data;
  const grades = work.map(w => w.grade).filter((g): g is number => g !== null);
  const average = grades.length
    ? (grades.reduce((a, b) => a + b, 0) / grades.length).toFixed(1)
    : "—";
  const present = attendance.filter(a => a.present).length;
  const stats: [string, string][] = [
    ["Təhvil verilib", String(work.length)],
    ["Qaçırılıb", String(missed.length)],
    ["Orta qiymət", average],
    [
      "Davamiyyət",
      attendance.length ? `${present} / ${attendance.length}` : "—",
    ],
  ];

  return (
    <div className="mt-4 space-y-4 text-sm">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-xl bg-slate-50 p-3">
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="mt-1 text-xl font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      <Section title="Tasklar" empty={!work.length && !missed.length}>
        {missed.map(m => (
          <Line
            key={`missed-${m.taskId}`}
            title={m.title}
            detail={m.dueAt ? formatDateTime(m.dueAt) : ""}
            badge={<Badge tone="red">Qaçırılıb</Badge>}
          />
        ))}
        {work.map(w => (
          <Line
            key={w.taskId}
            title={w.title}
            detail={formatDateTime(w.submittedAt)}
            badge={
              w.grade !== null ? (
                <Badge>{w.grade}/10</Badge>
              ) : (
                <Badge tone="amber">Gözləyir</Badge>
              )
            }
          />
        ))}
      </Section>
      <Section title="Dərslər" empty={!attendance.length}>
        {attendance.map(a => (
          <Line
            key={a.lessonId}
            title={a.title}
            detail={formatDateTime(a.startsAt)}
            badge={
              <Badge tone={a.present ? "green" : "amber"}>
                {a.present ? "İştirak edib" : "İştirak etməyib"}
              </Badge>
            }
          />
        ))}
      </Section>
    </div>
  );
}

function Section({
  title,
  empty,
  children,
}: {
  title: string;
  empty: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <h4 className="text-xs font-semibold text-slate-400">{title}</h4>
      {empty ? (
        <p className="mt-2 text-slate-400">Hələ qeyd yoxdur.</p>
      ) : (
        <ul className="mt-2 max-h-64 space-y-2 overflow-y-auto">{children}</ul>
      )}
    </div>
  );
}

function Line({
  title,
  detail,
  badge,
}: {
  title: string;
  detail: string;
  badge: React.ReactNode;
}) {
  return (
    <li className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
      <div className="min-w-0">
        <p className="truncate font-semibold">{title}</p>
        <p className="text-xs text-slate-500">{detail}</p>
      </div>
      {badge}
    </li>
  );
}
