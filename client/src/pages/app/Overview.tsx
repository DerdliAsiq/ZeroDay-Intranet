import {
  ArrowRight,
  CalendarDays,
  ClipboardCheck,
  Clock3,
  FileCheck2,
  Upload,
  Users,
} from "lucide-react";
import { Badge, Card } from "@/components/Panel";
import { deadlineInfo, formatDateTime } from "@/lib/dates";
import { trpc } from "@/lib/trpc";
import { DashFallback, type PageProps } from "./shared";

type Action = {
  key: string;
  tone: "amber" | "green" | "red" | "blue";
  title: string;
  detail: string;
  cta: string;
  onClick: () => void;
  icon: typeof ClipboardCheck;
};

const TONE: Record<Action["tone"], string> = {
  amber: "border-amber-200 bg-amber-50",
  green: "border-emerald-200 bg-emerald-50",
  red: "border-rose-200 bg-rose-50",
  blue: "border-blue-200 bg-blue-50",
};

// Rola görə "indi nə etməliyəm?" kartları: mentora qiymət gözləyən təhvillər və aktiv imtahanlar,
// tələbəyə açıq imtahan, yaxınlaşan son tarixlər və yeni qiymətlər.
function NextActions({ actions }: { actions: Action[] }) {
  if (!actions.length) return null;
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {actions.map(a => (
        <button
          key={a.key}
          onClick={a.onClick}
          className={`flex items-start gap-3 rounded-2xl border p-5 text-left transition hover:shadow-md ${TONE[a.tone]}`}
        >
          <a.icon size={20} className="mt-0.5 shrink-0 text-slate-700" />
          <span className="flex-1">
            <span className="block font-bold">{a.title}</span>
            <span className="mt-1 block text-sm text-slate-600">
              {a.detail}
            </span>
            <span className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-slate-900">
              {a.cta}
              <ArrowRight size={14} />
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

type SubLite = {
  taskId: number;
  status: string;
  grade: number | null;
  reviewedAt?: Date | string | null;
  taskTitle?: string | null;
};
type TaskLite = { id: number; title: string; dueAt: Date | string | null };

export default function Overview({ isStaff, navigate }: PageProps) {
  const dash = trpc.dashboard.useQuery();
  const exams = trpc.exams.list.useQuery();
  const specialties = trpc.specialties.available.useQuery(undefined, { enabled: !isStaff });
  if (!dash.data) return <DashFallback dash={dash} />;
  const data = dash.data;
  const subs = (data.submissions ?? []) as SubLite[];
  const tasks = (data.tasks ?? []) as TaskLite[];
  const actions: Action[] = [];
  if (isStaff) {
    const pending = subs.filter(s => s.status === "submitted").length;
    if (pending)
      actions.push({
        key: "grade",
        tone: "amber",
        icon: ClipboardCheck,
        title: `${pending} təhvil qiymət gözləyir`,
        detail: "Yan paneldə ardıcıl qiymətləndirin.",
        cta: "Qiymətləndir",
        onClick: () => navigate("manage"),
      });
    const activeExams =
      exams.data?.role === "staff"
        ? exams.data.exams.filter(e => e.status === "active")
        : [];
    if (activeExams.length)
      actions.push({
        key: "exams",
        tone: "blue",
        icon: FileCheck2,
        title: `${activeExams.length} aktiv imtahan`,
        detail: activeExams
          .map(e => e.title)
          .slice(0, 2)
          .join(", "),
        cta: "Nəticələrə bax",
        onClick: () =>
          navigate(
            "exams",
            activeExams.length === 1 ? activeExams[0].id : null
          ),
      });
  } else {
    const sp = specialties.data;
    if (sp && sp.mine.length === 0 && sp.specialties.length > 0)
      actions.push({
        key: "specialty",
        tone: "amber",
        icon: Users,
        title: "İxtisasınızı seçin",
        detail: "İxtisas seçmədən yalnız ümumi tapşırıq və dərsləri görürsünüz.",
        cta: "İxtisas seç",
        onClick: () => navigate("account"),
      });
    const studentExams = exams.data?.role === "student" ? exams.data.exams : [];
    for (const e of studentExams
      .filter(x => x.attempt?.status === "in_progress")
      .slice(0, 1)) {
      actions.push({
        key: `run-${e.id}`,
        tone: "red",
        icon: FileCheck2,
        title: `Davam edən imtahan: ${e.title}`,
        detail: "Vaxt gedir — imtahana qayıdın.",
        cta: "Davam et",
        onClick: () => navigate("exams", e.id),
      });
    }
    for (const e of studentExams
      .filter(x => x.open && !x.attempt)
      .slice(0, 2)) {
      actions.push({
        key: `exam-${e.id}`,
        tone: "blue",
        icon: FileCheck2,
        title: `Açıq imtahan: ${e.title}`,
        detail: `${e.questionCount} sual · ${e.durationMin} dəqiqə. Şifrəni müəllim deyəcək.`,
        cta: "İmtahanlara keç",
        onClick: () => navigate("exams"),
      });
    }
    const done = new Set(subs.map(s => s.taskId));
    const upcoming = tasks
      .filter(
        t =>
          t.dueAt && !done.has(t.id) && new Date(t.dueAt).getTime() > Date.now()
      )
      .sort(
        (a, b) => new Date(a.dueAt!).getTime() - new Date(b.dueAt!).getTime()
      );
    if (upcoming.length) {
      const first = upcoming[0];
      const d = deadlineInfo(first.dueAt);
      actions.push({
        key: "due",
        tone: d?.tone === "green" ? "green" : "amber",
        icon: Clock3,
        title: `${upcoming.length} tapşırıq təhvil gözləyir`,
        detail: `Ən yaxını: ${first.title} — ${d?.label ?? formatDateTime(first.dueAt)}`,
        cta: "Tapşırıqlara keç",
        onClick: () => navigate("tasks"),
      });
    }
    const graded = subs.filter(s => s.grade !== null && s.grade !== undefined);
    if (graded.length) {
      const last = graded[0];
      actions.push({
        key: "grades",
        tone: "green",
        icon: ClipboardCheck,
        title: `Son qiymətiniz: ${last.grade}/10`,
        detail: last.taskTitle ?? "Tapşırıq",
        cta: "Bütün qiymətlər",
        onClick: () => navigate("tasks"),
      });
    }
  }
  return (
    <>
      <section className="theme-fixed rounded-3xl bg-slate-950 p-7 text-white md:p-10">
        <p className="text-xs font-bold uppercase tracking-[.2em] text-emerald-400">
          Focus / practice / ship
        </p>
        <h2 className="mt-4 text-3xl font-bold tracking-tight md:text-5xl">
          Bilikdən nəticəyə.
          <br />
          <span className="text-emerald-400">Hər həftə bir addım.</span>
        </h2>
        <p className="mt-5 max-w-lg text-sm leading-7 text-slate-400">
          Tapşırıqları tamamla, həllərini təqdim et və sessiyanı qaçırma.
        </p>
      </section>
      <NextActions actions={actions} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {(
          [
            ["Aktiv tapşırıq", data?.stats.tasks ?? 0, ClipboardCheck],
            ["Təhvil", data?.stats.submissions ?? 0, Upload],
            ["Dərs sessiyası", data?.stats.lessons ?? 0, CalendarDays],
            ["Klub üzvü", data?.stats.students ?? 0, Users],
          ] as [string, number, typeof ClipboardCheck][]
        ).map(([label, value, Icon]) => {
          const I = Icon;
          return (
            <Card key={label} className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-sm text-slate-500">{label}</span>
                <I size={18} className="text-emerald-600" />
              </div>
              <p className="mt-5 text-3xl font-bold">{value}</p>
            </Card>
          );
        })}
      </div>
      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card className="p-6">
          <div className="flex items-center justify-between">
            <h3 className="font-bold">Son tapşırıqlar</h3>
            <button
              onClick={() => navigate("tasks")}
              className="text-xs font-semibold text-emerald-600"
            >
              Hamısına bax
            </button>
          </div>
          <div className="mt-5 space-y-3">
            {(data?.tasks || [])
              .slice(0, 4)
              .map(
                (t: {
                  id: number;
                  title: string;
                  dueAt: Date | string | null;
                  assigneeIds: number[] | null;
                }) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between rounded-xl bg-slate-50 p-4"
                  >
                    <div>
                      <p className="font-semibold">{t.title}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {t.assigneeIds?.length ? "Xüsusi" : "Hamıya"} —{" "}
                        {t.dueAt
                          ? `son tarix: ${formatDateTime(t.dueAt)}`
                          : "son tarix yoxdur"}
                      </p>
                    </div>
                    {(() => {
                      const d = deadlineInfo(t.dueAt);
                      return d ? (
                        <Badge tone={d.tone}>{d.label}</Badge>
                      ) : (
                        <Badge tone="slate">Açıq</Badge>
                      );
                    })()}
                  </div>
                )
              )}
            {!data?.tasks?.length && (
              <p className="py-8 text-center text-sm text-slate-400">
                Hələ tapşırıq yoxdur.
              </p>
            )}
          </div>
        </Card>
        <Card className="p-6">
          <h3 className="font-bold">Növbəti sessiyalar</h3>
          <div className="mt-5 space-y-3">
            {(data?.lessons || [])
              .slice(0, 3)
              .map(
                (l: {
                  id: number;
                  title: string;
                  startsAt: Date | string;
                  room: string | null;
                }) => (
                  <div
                    key={l.id}
                    className="flex gap-3 rounded-xl bg-slate-50 p-4"
                  >
                    <div className="grid size-10 place-items-center rounded-lg bg-white text-emerald-600">
                      <Clock3 size={18} />
                    </div>
                    <div>
                      <p className="font-semibold">{l.title}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {formatDateTime(l.startsAt)} — {l.room || "Onlayn"}
                      </p>
                    </div>
                  </div>
                )
              )}
            {!data?.lessons?.length && (
              <p className="py-8 text-center text-sm text-slate-400">
                Cədvəl boşdur.
              </p>
            )}
          </div>
        </Card>
      </div>
    </>
  );
}
