import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Badge, Card } from "@/components/Panel";
import BadgeManager from "@/components/BadgeManager";
import ProgressSummary from "@/components/ProgressSummary";
import { type RubricItem } from "@/components/RubricBreakdown";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { formatDateTime } from "@/lib/dates";
import { trpc } from "@/lib/trpc";
import {
  DashFallback,
  DownloadButton,
  useRefreshLists,
  type SubmissionRow,
} from "./shared";

type Row = SubmissionRow & {
  feedback: string | null;
  fileSize: number | null;
  submittedAt: Date | string;
  reviewedAt: Date | string | null;
  rubricScores: number[] | null;
  taskRubric: RubricItem[] | null;
};

type Filter = "all" | "submitted" | "reviewed";

function GradePanel({
  row,
  taskTitle,
  position,
  total,
  onPrev,
  onNext,
  onClose,
}: {
  row: Row;
  taskTitle: string;
  position: number;
  total: number;
  onPrev: (() => void) | null;
  onNext: (() => void) | null;
  onClose: () => void;
}) {
  const refreshAll = useRefreshLists();
  const [grade, setGrade] = useState(
    row.grade !== null ? String(row.grade) : ""
  );
  const [feedback, setFeedback] = useState(row.feedback ?? "");
  const rubric = row.taskRubric?.length ? row.taskRubric : null;
  const initialScores = () =>
    rubric?.map((_, i) => String(row.rubricScores?.[i] ?? "")) ?? [];
  const [scores, setScores] = useState(initialScores);
  // Başqa təhvilə keçəndə formu həmin təhvilin məlumatı ilə doldur.
  useEffect(() => {
    setGrade(row.grade !== null ? String(row.grade) : "");
    setFeedback(row.feedback ?? "");
    setScores(initialScores());
  }, [row.id, row.grade, row.feedback, row.rubricScores]);

  const review = trpc.submissions.review.useMutation({
    onError: e => toast.error(e.message),
  });
  const inRange = (value: string, max: number) =>
    value.trim() !== "" &&
    Number.isInteger(Number(value)) &&
    Number(value) >= 0 &&
    Number(value) <= max;
  const sum = scores.reduce((acc, s) => acc + (Number(s) || 0), 0);
  const valid = rubric
    ? rubric.every((r, i) => inRange(scores[i] ?? "", r.max))
    : inRange(grade, 10);
  const graded = row.grade !== null;
  const save = (thenNext: boolean) => {
    review.mutate(
      {
        id: row.id,
        ...(rubric ? { scores: scores.map(Number) } : { grade: Number(grade) }),
        feedback: feedback.trim() || undefined,
      },
      {
        onSuccess: () => {
          toast.success(graded ? "Qiymət yeniləndi" : "Qiymət verildi");
          refreshAll();
          if (thenNext && onNext) onNext();
        },
      }
    );
  };

  return (
    <>
      <SheetHeader className="border-b border-slate-100 pb-4">
        <div className="flex items-center justify-between gap-2 pr-8 text-xs text-slate-400">
          <span>
            {position} / {total}
          </span>
          <div className="flex gap-1">
            <button
              type="button"
              className="rounded-lg p-1.5 hover:bg-slate-100 disabled:opacity-30"
              disabled={!onPrev}
              onClick={() => onPrev?.()}
              aria-label="Əvvəlki təhvil"
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              className="rounded-lg p-1.5 hover:bg-slate-100 disabled:opacity-30"
              disabled={!onNext}
              onClick={() => onNext?.()}
              aria-label="Növbəti təhvil"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
        <SheetTitle>{row.studentName || "Ad yoxdur"}</SheetTitle>
        <SheetDescription>
          {row.studentEmail || `#${row.studentId}`}
        </SheetDescription>
      </SheetHeader>

      <div className="flex-1 space-y-5 overflow-y-auto px-4 py-2 text-sm">
        <div>
          <p className="text-xs font-semibold text-slate-400">Task</p>
          <p className="mt-1 font-semibold">{taskTitle}</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-xs font-semibold text-slate-400">Təhvil vaxtı</p>
            <p className="mt-1">{formatDateTime(row.submittedAt)}</p>
          </div>
          <div>
            <p className="text-xs font-semibold text-slate-400">Vəziyyət</p>
            <p className="mt-1">
              {graded ? (
                <Badge tone="green">Qiymətləndirilib</Badge>
              ) : (
                <Badge tone="amber">Gözləyir</Badge>
              )}
            </p>
          </div>
        </div>
        <div>
          <p className="text-xs font-semibold text-slate-400">Fayl</p>
          <div className="mt-1">
            {row.fileName && row.fileSize !== null ? (
              <DownloadButton id={row.id} fileName={row.fileName} />
            ) : row.fileName ? (
              <span className="text-slate-500">
                {row.fileName}{" "}
                <span className="text-xs text-slate-400">
                  (qiymətləndirildikdən sonra silinib)
                </span>
              </span>
            ) : (
              <span className="text-slate-500">{row.note || "—"}</span>
            )}
          </div>
        </div>

        <div className="space-y-3 rounded-xl bg-slate-50 p-4">
          {rubric ? (
            <div className="space-y-2">
              {rubric.map((r, i) => (
                <label
                  key={i}
                  className="flex items-center justify-between gap-3 text-xs font-semibold text-slate-500"
                >
                  {r.label} (0–{r.max})
                  <input
                    className="field !w-20 shrink-0 text-center"
                    type="number"
                    min={0}
                    max={r.max}
                    step={1}
                    inputMode="numeric"
                    value={scores[i] ?? ""}
                    onChange={e =>
                      setScores(prev =>
                        rubric.map((_, x) =>
                          x === i ? e.target.value : (prev[x] ?? "")
                        )
                      )
                    }
                  />
                </label>
              ))}
              <p className="text-right text-sm font-bold">Cəmi: {sum} / 10</p>
            </div>
          ) : (
            <label className="block text-xs font-semibold text-slate-500">
              Qiymət (0–10)
              <input
                className="field mt-1 w-28 text-center"
                type="number"
                min={0}
                max={10}
                step={1}
                inputMode="numeric"
                value={grade}
                onChange={e => setGrade(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter" && valid) save(true);
                }}
              />
            </label>
          )}
          <label className="block text-xs font-semibold text-slate-500">
            Rəy (tələbə görəcək)
            <textarea
              className="field mt-1 min-h-28"
              value={feedback}
              onChange={e => setFeedback(e.target.value)}
            />
          </label>
          {graded && (
            <p className="text-xs text-amber-700">
              Bu təhvil artıq qiymətləndirilib — saxlasanız qiymət və rəy
              yenilənəcək.
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-t border-slate-100 p-4">
        <button
          className="primary flex-1"
          disabled={!valid || review.isPending}
          onClick={() => save(true)}
        >
          {review.isPending
            ? "Saxlanılır..."
            : onNext
              ? "Saxla və növbətiyə keç"
              : graded
                ? "Qiyməti yenilə"
                : "Qiymət ver"}
        </button>
        {onNext && (
          <button
            className="secondary text-sm"
            disabled={!valid || review.isPending}
            onClick={() => save(false)}
          >
            Yalnız saxla
          </button>
        )}
        <button
          className="rounded-xl px-4 text-sm font-semibold text-slate-500 hover:bg-slate-100"
          onClick={onClose}
        >
          Bağla
        </button>
      </div>
    </>
  );
}

export default function Manage() {
  const dash = trpc.dashboard.useQuery();
  const [subLimit, setSubLimit] = useState(200);
  const allSubs = trpc.submissions.list.useQuery({ limit: subLimit });
  const allTasks = trpc.tasks.listAll.useQuery();
  const [filter, setFilter] = useState<Filter>("submitted");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  // Ayrıca seçim: heç təhvil verməyən tələbə təhvil siyahısında görünmür.
  const students = trpc.students.list.useQuery();
  const [studentId, setStudentId] = useState<number | null>(null);

  const taskTitles = useMemo(() => {
    const m: Record<number, string> = {};
    for (const t of (dash.data?.tasks ?? []) as { id: number; title: string }[])
      m[t.id] = t.title;
    for (const t of (allTasks.data ?? []) as { id: number; title: string }[])
      m[t.id] = t.title;
    return m;
  }, [dash.data, allTasks.data]);

  if (!dash.data) return <DashFallback dash={dash} />;
  const all = (allSubs.data ?? dash.data.submissions ?? []) as Row[];
  const q = search.trim().toLowerCase();
  const visible = all.filter(
    s =>
      (filter === "all" || s.status === filter) &&
      (q === "" ||
        (s.studentName ?? "").toLowerCase().includes(q) ||
        (s.studentEmail ?? "").toLowerCase().includes(q) ||
        (taskTitles[s.taskId] ?? "").toLowerCase().includes(q) ||
        (s.fileName ?? "").toLowerCase().includes(q))
  );
  // Saylar serverdən: siyahı limitlidir.
  const { pending, submissions: total } = dash.data.stats;
  const done = total - pending;
  const tabs: { id: Filter; label: string }[] = [
    { id: "submitted", label: `Gözləyən (${pending})` },
    { id: "reviewed", label: `Qiymətləndirilən (${done})` },
    { id: "all", label: `Hamısı (${total})` },
  ];
  // Panel açıq olan təhvil qiymətləndiriləndə "Gözləyən" siyahısından çıxır; o halda
  // panel bağlanmasın deyə sətri bütün siyahıdan tapırıq.
  const openRow =
    openId === null ? null : (all.find(s => s.id === openId) ?? null);
  const idx = openRow ? visible.findIndex(s => s.id === openRow.id) : -1;
  const prevRow = idx > 0 ? visible[idx - 1] : null;
  const nextRow =
    idx >= 0 && idx < visible.length - 1 ? visible[idx + 1] : null;
  const taskTitle = (id: number) => taskTitles[id] ?? `Task #${id} (silinib)`;

  return (
    <>
      <Card className="mb-5 p-6">
        <h3 className="font-bold">Tələbə irəliləyişi</h3>
        <select
          className="field mt-3 max-w-sm"
          aria-label="Tələbə seçin"
          value={studentId ?? ""}
          onChange={e =>
            setStudentId(e.target.value ? Number(e.target.value) : null)
          }
        >
          <option value="">Tələbə seçin</option>
          {(students.data ?? []).map(s => (
            <option key={s.id} value={s.id}>
              {s.name || s.email || `#${s.id}`}
            </option>
          ))}
        </select>
        {studentId !== null && (
          <ProgressSummary key={studentId} studentId={studentId} />
        )}
      </Card>
      <BadgeManager studentId={studentId} />
      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">Təhvillər və qiymətləndirmə</h3>
          {pending > 0 && (
            <Badge tone="amber">{pending} təhvil qiymət gözləyir</Badge>
          )}
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {tabs.map(t => (
            <button
              key={t.id}
              onClick={() => setFilter(t.id)}
              aria-pressed={filter === t.id}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${filter === t.id ? "bg-slate-950 text-white" : "bg-slate-100 text-slate-500 hover:bg-slate-200"}`}
            >
              {t.label}
            </button>
          ))}
          <input
            className="field ml-auto w-full !py-2 !text-xs sm:w-56"
            placeholder="Ad, task, fayl axtar..."
            aria-label="Təhvillərdə axtar"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>

        <div className="mt-5 overflow-x-auto">
          {/* Telefonda cədvəl əvəzinə kart siyahısı. */}
          <ul className="space-y-3 md:hidden">
            {visible.map(s => (
              <li key={s.id}>
                <button
                  className="w-full rounded-xl border border-slate-100 bg-slate-50 p-4 text-left hover:bg-slate-100"
                  onClick={() => setOpenId(s.id)}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">
                        {s.studentName || (
                          <span className="text-slate-400">Ad yoxdur</span>
                        )}
                      </p>
                      <p className="truncate text-xs text-slate-400">
                        {s.studentEmail || `#${s.studentId}`}
                      </p>
                    </div>
                    <Badge tone={s.status === "reviewed" ? "green" : "amber"}>
                      {s.status === "reviewed"
                        ? "Qiymətləndirilib"
                        : "Gözləyir"}
                    </Badge>
                  </div>
                  <p className="mt-2 line-clamp-2 text-sm">
                    {taskTitle(s.taskId)}
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-3 text-xs text-slate-500">
                    <span>{formatDateTime(s.submittedAt)}</span>
                    <span className="font-semibold text-slate-700">
                      {s.grade !== null
                        ? `${s.grade}/10`
                        : s.status === "reviewed"
                          ? "—"
                          : "Qiymət ver →"}
                    </span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
          <table className="hidden w-full min-w-[560px] text-left text-sm md:table">
            <thead className="border-b border-slate-100 text-xs text-slate-400">
              <tr>
                <th className="pb-3">Tələbə</th>
                <th className="pb-3">Task</th>
                <th className="pb-3">Təhvil</th>
                <th className="pb-3">Vəziyyət</th>
                <th className="pb-3">Qiymət</th>
                <th className="pb-3">
                  <span className="sr-only">Əməliyyat</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map(s => (
                <tr
                  key={s.id}
                  className="cursor-pointer border-b border-slate-50 hover:bg-slate-50"
                  onClick={() => setOpenId(s.id)}
                >
                  <td className="py-3">
                    <p className="font-semibold">
                      {s.studentName || (
                        <span className="text-slate-400">Ad yoxdur</span>
                      )}
                    </p>
                    <p className="text-xs text-slate-400">
                      {s.studentEmail || `#${s.studentId}`}
                    </p>
                  </td>
                  <td>{taskTitle(s.taskId)}</td>
                  <td className="text-xs text-slate-500">
                    {formatDateTime(s.submittedAt)}
                  </td>
                  <td>
                    <Badge tone={s.status === "reviewed" ? "green" : "amber"}>
                      {s.status === "reviewed"
                        ? "Qiymətləndirilib"
                        : "Gözləyir"}
                    </Badge>
                  </td>
                  <td>
                    {s.grade !== null ? (
                      <b>{s.grade}/10</b>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="text-right">
                    <button
                      className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700"
                      onClick={e => {
                        e.stopPropagation();
                        setOpenId(s.id);
                      }}
                    >
                      {s.status === "reviewed" ? "Bax" : "Qiymət ver"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {all.length === 0 && (
            <p className="py-8 text-center text-sm text-slate-400">
              Hələ təhvil yoxdur.
            </p>
          )}
          {all.length > 0 && visible.length === 0 && (
            <p className="py-8 text-center text-sm text-slate-400">
              {filter === "submitted" && q === ""
                ? "Qiymət gözləyən təhvil yoxdur."
                : "Axtarışa uyğun təhvil yoxdur."}
            </p>
          )}
          {all.length >= subLimit && (
            <button
              className="primary mx-auto mt-4 !py-2 !text-xs"
              onClick={() => setSubLimit(v => v + 200)}
            >
              Daha çox yüklə
            </button>
          )}
        </div>

        <Sheet
          open={!!openRow}
          onOpenChange={o => {
            if (!o) setOpenId(null);
          }}
        >
          <SheetContent className="flex w-full flex-col bg-white sm:max-w-lg">
            {openRow && (
              <GradePanel
                row={openRow}
                taskTitle={taskTitle(openRow.taskId)}
                position={idx >= 0 ? idx + 1 : 1}
                total={Math.max(visible.length, 1)}
                onPrev={prevRow ? () => setOpenId(prevRow.id) : null}
                onNext={nextRow ? () => setOpenId(nextRow.id) : null}
                onClose={() => setOpenId(null)}
              />
            )}
          </SheetContent>
        </Sheet>
      </Card>
    </>
  );
}
