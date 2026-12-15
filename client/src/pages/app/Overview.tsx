import {
  ArrowRight,
  CalendarDays,
  ClipboardCheck,
  Clock3,
  FileCheck2,
  Upload,
  Users,
} from "lucide-react";
import BadgeIcon, { badgeImageUrl } from "@/components/BadgeIcon";
import { Badge, Card } from "@/components/Panel";
import { deadlineInfo, formatDateTime, splitLessons } from "@/lib/dates";
import { trpc } from "@/lib/trpc";
import { DashFallback, type PageProps } from "./shared";
import ProgressSummary from "@/components/ProgressSummary";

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
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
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
type LessonLite = {
  id: number;
  title: string;
  startsAt: Date | string;
  endsAt: Date | string;
  room: string | null;
};

// Afiş: ən yaxın hadisə. `task` yalnız son tarix dərsdən tez olanda verilir.
function NextUp({
  lesson,
  task,
  onOpenTasks,
}: {
  lesson?: LessonLite;
  task?: TaskLite;
  onOpenTasks: () => void;
}) {
  let title = "Yaxın vaxtda dərs və ya son tarix yoxdur";
  let detail = "";
  if (task) {
    title = task.title;
    detail = `Son tarix: ${formatDateTime(task.dueAt)} (${deadlineInfo(task.dueAt)?.label})`;
  } else if (lesson) {
    title = lesson.title;
    const when =
      new Date(lesson.startsAt).getTime() <= Date.now()
        ? "Dərs davam edir"
        : `Növbəti dərs: ${formatDateTime(lesson.startsAt)}`;
    detail = `${when}, ${lesson.room || "Onlayn"}`;
  }
  return (
    <section className="theme-fixed rounded-2xl bg-slate-950 p-6 text-white md:p-8">
      <h2 className="text-2xl font-bold tracking-tight md:text-3xl">{title}</h2>
      {detail && <p className="mt-2 text-sm text-emerald-400">{detail}</p>}
      {task && (
        <button
          onClick={onOpenTasks}
          className="mt-4 inline-flex items-center gap-1 text-sm font-bold"
        >
          Tasklara keç
          <ArrowRight size={14} />
        </button>
      )}
    </section>
  );
}

export default function Overview({ isStaff, navigate }: PageProps) {
  const dash = trpc.dashboard.useQuery();
  const exams = trpc.exams.list.useQuery();
  const badges = trpc.badges.mine.useQuery(undefined, { enabled: !isStaff });
  if (!dash.data) return <DashFallback dash={dash} />;
  const data = dash.data;
  const subs = (data.submissions ?? []) as SubLite[];
  const tasks = (data.tasks ?? []) as TaskLite[];
  const lessons = splitLessons((data.lessons ?? []) as LessonLite[]).upcoming;
  // Müəllimdə təhvillər bütün tələbələrindir, ona görə orada heç nə çıxarılmır.
  const done = new Set(isStaff ? [] : subs.map(s => s.taskId));
  const openDue = tasks
    .filter(
      t =>
        t.dueAt && !done.has(t.id) && new Date(t.dueAt).getTime() > Date.now()
    )
    .sort(
      (a, b) => new Date(a.dueAt!).getTime() - new Date(b.dueAt!).getTime()
    );
  const bannerTask =
    openDue[0] &&
    (!lessons[0] ||
      new Date(openDue[0].dueAt!).getTime() <
        new Date(lessons[0].startsAt).getTime())
      ? openDue[0]
      : undefined;
  const actions: Action[] = [];
  if (isStaff) {
    const pending = data.stats.pending;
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
    // Afiş həmin tapşırığı göstərirsə, kartı təkrar etmirik.
    if (openDue.length && !bannerTask) {
      const first = openDue[0];
      const d = deadlineInfo(first.dueAt);
      actions.push({
        key: "due",
        tone: d?.tone === "green" ? "green" : "amber",
        icon: Clock3,
        title: `${openDue.length} task təhvil gözləyir`,
        detail: `Ən yaxını: ${first.title} — ${d?.label ?? formatDateTime(first.dueAt)}`,
        cta: "Tasklara keç",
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
        detail: last.taskTitle ?? "Task",
        cta: "Bütün qiymətlər",
        onClick: () => navigate("tasks"),
      });
    }
  }
  return (
    <>
      <NextUp
        lesson={lessons[0]}
        task={bannerTask}
        onOpenTasks={() => navigate("tasks")}
      />
      <NextActions actions={actions} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {(
          [
            ["Aktiv task", data?.stats.tasks ?? 0, ClipboardCheck],
            ["Təhvil", data?.stats.submissions ?? 0, Upload],
            ["Qarşıdakı dərslər", lessons.length, CalendarDays],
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
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card className="p-6">
          <div className="flex items-center justify-between">
            <h3 className="font-bold">Son tasklar</h3>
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
                    className="flex items-start justify-between gap-3 rounded-xl bg-slate-50 p-4"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold">{t.title}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {t.assigneeIds?.length
                          ? "Seçilmiş tələbələrə"
                          : "Hamıya"}{" "}
                        —{" "}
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
                        <Badge tone="slate">Müddətsiz</Badge>
                      );
                    })()}
                  </div>
                )
              )}
            {!data?.tasks?.length && (
              <p className="py-8 text-center text-sm text-slate-400">
                Hələ task yoxdur.
              </p>
            )}
          </div>
        </Card>
        <Card className="p-6">
          <h3 className="font-bold">Növbəti dərslər</h3>
          <div className="mt-5 space-y-3">
            {lessons.slice(0, 3).map(l => (
              <div key={l.id} className="flex gap-3 rounded-xl bg-slate-50 p-4">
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
            ))}
            {!lessons.length && (
              <p className="py-8 text-center text-sm text-slate-400">
                Qarşıda dərs yoxdur.
              </p>
            )}
          </div>
        </Card>
      </div>
      {!isStaff && !!badges.data?.length && (
        <Card className="mt-6 p-6">
          <h3 className="font-bold">Rozetlərim</h3>
          <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {badges.data.map(b => (
              <li
                key={b.id}
                className="flex items-center gap-3 rounded-xl bg-slate-50 p-4"
              >
                <BadgeIcon
                  color={b.color}
                  shape={b.shape}
                  name={b.name}
                  size={48}
                  imageUrl={badgeImageUrl(
                    b.badgeId,
                    b.hasImage,
                    b.imageUpdatedAt
                  )}
                />
                <div className="min-w-0">
                  <p className="font-semibold">{b.name}</p>
                  {b.description && (
                    <p className="mt-0.5 text-xs text-slate-500">
                      {b.description}
                    </p>
                  )}
                  <p className="mt-0.5 text-xs text-slate-400">
                    {formatDateTime(b.createdAt)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {!isStaff && (
        <Card className="mt-6 p-6">
          <h3 className="font-bold">İrəliləyişim</h3>
          <ProgressSummary />
        </Card>
      )}
    </>
  );
}
