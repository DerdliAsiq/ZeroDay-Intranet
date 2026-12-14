import { useState } from "react";
import { FileText, Plus, Upload } from "lucide-react";
import { toast } from "sonner";
import AssigneePicker from "@/components/AssigneePicker";
import ConfirmButton from "@/components/ConfirmButton";
import { Badge, Card } from "@/components/Panel";
import RubricBreakdown, { type RubricItem } from "@/components/RubricBreakdown";
import { deadlineInfo, formatDateTime, localInputToIso } from "@/lib/dates";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { readFileAsDataUrl, trpcMutationWithProgress } from "@/lib/upload";
import { trpc } from "@/lib/trpc";
import {
  DEFAULT_ALLOWED_TYPES,
  FILE_TYPE_PRESETS,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_MB,
} from "@shared/const";
import {
  DashFallback,
  DownloadButton,
  useRefreshLists,
  type PageProps,
} from "./shared";

const EMPTY_TASK = {
  title: "",
  description: "",
  dueAt: "",
  allowedTypes: DEFAULT_ALLOWED_TYPES,
  assigneeIds: [] as number[],
  specialtyId: null as number | null,
  rubric: [] as RubricItem[],
};

export default function Tasks({ isStaff, isAdmin }: PageProps) {
  const dash = trpc.dashboard.useQuery();
  const refreshAll = useRefreshLists();
  const allTasks = trpc.tasks.listAll.useQuery(undefined, { enabled: isStaff });
  const students = trpc.students.list.useQuery(undefined, { enabled: isStaff });
  const specialtyList = trpc.specialties.list.useQuery(undefined, {
    enabled: isAdmin,
  });
  const [task, setTask] = useState(EMPTY_TASK);
  const [creating, setCreating] = useState(false);
  // Fayl təhvili: əvvəl brauzerdə oxunur, sonra serverə yüklənir — hər ikisinin faizi göstərilir.
  const [upload, setUpload] = useState<{
    taskId: number;
    phase: "reading" | "uploading" | "saving";
    percent: number;
  } | null>(null);
  const createTask = trpc.tasks.create.useMutation({
    onSuccess: () => {
      toast.success("Task yaradıldı");
      setTask(EMPTY_TASK);
      setCreating(false);
      refreshAll();
    },
    onError: e => toast.error(e.message),
  });
  const setTaskStatus = trpc.tasks.setStatus.useMutation({
    onSuccess: () => {
      toast.success("Yeniləndi");
      refreshAll();
    },
    onError: e => toast.error(e.message),
  });
  const removeTask = trpc.tasks.remove.useMutation({
    onSuccess: () => {
      toast.success("Silindi");
      refreshAll();
    },
    onError: e => toast.error(e.message),
  });
  const toggleAssignee = (id: number) => {
    setTask(t =>
      t.assigneeIds.includes(id)
        ? { ...t, assigneeIds: t.assigneeIds.filter(x => x !== id) }
        : { ...t, assigneeIds: [...t.assigneeIds, id] }
    );
  };
  const toggleType = (ext: string) => {
    setTask(t =>
      t.allowedTypes.includes(ext)
        ? { ...t, allowedTypes: t.allowedTypes.filter(x => x !== ext) }
        : { ...t, allowedTypes: [...t.allowedTypes, ext] }
    );
  };
  const doSubmit = (taskId: number, allowed?: string[] | null) => {
    if (upload) return;
    const input = document.createElement("input");
    input.type = "file";
    input.accept = (allowed?.length ? allowed : DEFAULT_ALLOWED_TYPES)
      .map(e => `.${e}`)
      .join(",");
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (file.size > MAX_UPLOAD_BYTES) {
        toast.error(`Fayl ${MAX_UPLOAD_MB}MB-dan böyük ola bilməz`);
        return;
      }
      try {
        setUpload({ taskId, phase: "reading", percent: 0 });
        const fileData = await readFileAsDataUrl(file, percent =>
          setUpload({ taskId, phase: "reading", percent })
        );
        setUpload({ taskId, phase: "uploading", percent: 0 });
        await trpcMutationWithProgress(
          "submissions.create",
          {
            taskId,
            note: "Fayl əlavə edilib",
            fileName: file.name,
            fileType: file.type,
            fileData,
          },
          percent =>
            setUpload({
              taskId,
              phase: percent >= 100 ? "saving" : "uploading",
              percent,
            })
        );
        toast.success("Təhvil göndərildi");
        refreshAll();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Təhvil verilmədi");
      } finally {
        setUpload(null);
      }
    };
    input.click();
  };

  const setCriterion = (index: number, patch: Partial<RubricItem>) =>
    setTask(t => ({
      ...t,
      rubric: t.rubric.map((r, i) => (i === index ? { ...r, ...patch } : r)),
    }));
  const rubricTotal = task.rubric.reduce((sum, r) => sum + r.max, 0);

  if (!dash.data) return <DashFallback dash={dash} />;
  const data = dash.data;
  const taskTitles: Record<number, string> = {};
  for (const t of (data.tasks ?? []) as { id: number; title: string }[])
    taskTitles[t.id] = t.title;
  for (const t of (allTasks.data ?? []) as { id: number; title: string }[])
    taskTitles[t.id] = t.title;
  return (
    <section className="grid grid-cols-1 gap-5">
      {isStaff && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-500">
            {(data?.tasks ?? []).length} aktiv task
          </p>
          <button className="primary" onClick={() => setCreating(true)}>
            <Plus size={16} />
            Yeni task
          </button>
        </div>
      )}
      {!(data?.tasks ?? []).length && (
        <Card className="p-10 text-center text-sm text-slate-400">
          {isStaff
            ? 'Hələ aktiv task yoxdur — "Yeni task" ilə yaradın.'
            : "Hazırda aktiv task yoxdur."}
        </Card>
      )}
      {(data?.tasks || []).map(
        (t: {
          id: number;
          title: string;
          description: string;
          dueAt: Date | string | null;
          allowedTypes: string[] | null;
          assigneeIds: number[] | null;
          rubric: RubricItem[] | null;
        }) => {
          const mySub = (
            (data?.submissions ?? []) as {
              id: number;
              taskId: number;
              status: string;
              grade: number | null;
              feedback: string | null;
              fileName: string | null;
              submittedAt: Date | string;
              rubricScores: number[] | null;
            }[]
          ).find(s => s.taskId === t.id);
          const pastDue = t.dueAt
            ? new Date(t.dueAt).getTime() < Date.now()
            : false;
          const due = deadlineInfo(t.dueAt);
          const graded = mySub?.grade !== null && mySub?.grade !== undefined;
          return (
            <Card key={t.id} className="p-6">
              <div className="flex flex-col justify-between gap-4 md:flex-row">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    {t.assigneeIds?.length ? (
                      <Badge tone="blue">Seçilmiş tələbələrə</Badge>
                    ) : null}
                    {!isStaff && mySub ? (
                      <Badge tone={graded ? "green" : "blue"}>
                        {graded
                          ? `Qiymət: ${mySub.grade}/10`
                          : "Təhvil verilib — yoxlanılır"}
                      </Badge>
                    ) : (
                      due && <Badge tone={due.tone}>{due.label}</Badge>
                    )}
                  </div>
                  <h3 className="mt-3 text-xl font-bold">{t.title}</h3>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
                    {t.description}
                  </p>
                  <p className="mt-2 text-xs text-slate-400">
                    İcazə verilən formatlar:{" "}
                    {(t.allowedTypes ?? []).join(", ").toUpperCase() ||
                      "Hamısı"}
                  </p>
                  <RubricBreakdown
                    rubric={t.rubric}
                    scores={graded ? mySub?.rubricScores : null}
                  />
                  {!isStaff && mySub && (
                    <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <FileText size={14} />
                      Təhviliniz ({formatDateTime(mySub.submittedAt)}):{" "}
                      {mySub.fileName && !graded ? (
                        <DownloadButton
                          id={mySub.id}
                          fileName={mySub.fileName}
                        />
                      ) : (
                        <span className="font-semibold text-slate-700">
                          {mySub.fileName ?? "fayl yoxdur"}
                        </span>
                      )}
                      {graded && mySub.fileName && (
                        <span className="text-slate-400">
                          (qiymətləndirildikdən sonra fayl silinib)
                        </span>
                      )}
                    </p>
                  )}
                  {mySub?.feedback && (
                    <p className="mt-2 max-w-2xl rounded-xl bg-emerald-50 p-3 text-sm leading-6 text-emerald-800">
                      Rəy: {mySub.feedback}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="text-xs text-slate-400">
                    Son tarix: {t.dueAt ? formatDateTime(t.dueAt) : "yoxdur"}
                  </span>
                  {!isStaff && upload?.taskId === t.id && (
                    <div className="w-44" role="status" aria-live="polite">
                      <p className="mb-1 text-xs font-semibold text-slate-600">
                        {upload.phase === "reading"
                          ? "Fayl hazırlanır"
                          : upload.phase === "uploading"
                            ? "Yüklənir"
                            : "Saxlanılır"}
                        ...{" "}
                        {upload.phase === "saving" ? "" : `${upload.percent}%`}
                      </p>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full bg-emerald-500 transition-all ${upload.phase === "saving" ? "animate-pulse" : ""}`}
                          style={{
                            width: `${upload.phase === "reading" ? upload.percent / 4 : upload.phase === "uploading" ? 25 + (upload.percent * 3) / 4 : 100}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}
                  {!isStaff &&
                    !pastDue &&
                    !mySub &&
                    upload?.taskId !== t.id && (
                      <button
                        disabled={!!upload}
                        onClick={() => doSubmit(t.id, t.allowedTypes)}
                        className="flex items-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-40"
                      >
                        <Upload size={15} />
                        Təhvil ver
                      </button>
                    )}
                  {isStaff && (
                    <button
                      onClick={() =>
                        setTaskStatus.mutate({ id: t.id, status: "archived" })
                      }
                      className="secondary"
                    >
                      Arxivlə
                    </button>
                  )}
                  {isStaff && (
                    <ConfirmButton
                      onConfirm={() => removeTask.mutate({ id: t.id })}
                      className="danger"
                      armedClassName="rounded-xl bg-red-600 px-4 py-2.5 text-xs font-bold text-white"
                      pending={
                        removeTask.isPending &&
                        removeTask.variables?.id === t.id
                      }
                    >
                      Sil
                    </ConfirmButton>
                  )}
                </div>
              </div>
            </Card>
          );
        }
      )}
      {!isStaff &&
        ((data?.submissions ?? []) as { taskId: number }[]).some(
          s =>
            !(data?.tasks ?? []).some((t: { id: number }) => t.id === s.taskId)
        ) && (
          <Card className="p-6">
            <h3 className="font-bold">Arxivdəki taskların qiymətləri</h3>
            <div className="mt-4 space-y-3">
              {(
                (data?.submissions ?? []) as {
                  taskId: number;
                  grade: number | null;
                  feedback: string | null;
                  status: string;
                  taskTitle?: string | null;
                  taskRubric: RubricItem[] | null;
                  rubricScores: number[] | null;
                }[]
              )
                .filter(
                  s =>
                    !(data?.tasks ?? []).some(
                      (t: { id: number }) => t.id === s.taskId
                    )
                )
                .map(s => (
                  <div
                    key={`${s.taskId}`}
                    className="flex flex-col gap-2 rounded-xl bg-slate-50 p-4 md:flex-row md:items-center md:justify-between"
                  >
                    <div>
                      <p className="font-semibold">
                        {s.taskTitle ??
                          taskTitles[s.taskId] ??
                          `Task #${s.taskId}`}
                      </p>
                      {s.rubricScores && (
                        <RubricBreakdown
                          rubric={s.taskRubric}
                          scores={s.rubricScores}
                        />
                      )}
                      {s.feedback && (
                        <p className="mt-1 max-w-2xl rounded-xl bg-emerald-50 p-2 text-sm leading-6 text-emerald-800">
                          Rəy: {s.feedback}
                        </p>
                      )}
                    </div>
                    {s.grade !== null && s.grade !== undefined ? (
                      <Badge>Qiymət: {s.grade}/10</Badge>
                    ) : (
                      <Badge tone="amber">
                        {s.status === "reviewed"
                          ? "Qiymətləndirilib"
                          : "Gözləyir"}
                      </Badge>
                    )}
                  </div>
                ))}
            </div>
          </Card>
        )}
      {isStaff && (
        <Dialog open={creating} onOpenChange={setCreating}>
          <DialogContent className="max-h-[90vh] overflow-y-auto bg-white sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>Yeni task</DialogTitle>
              <DialogDescription>
                Tələbələr taskı dərhal görəcək.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className="text-xs font-semibold text-slate-500">
                Task adı
                <input
                  className="field mt-1"
                  placeholder="Məs. SQL injection laboratoriyası"
                  aria-label="Məs. SQL injection laboratoriyası"
                  value={task.title}
                  onChange={e => setTask({ ...task, title: e.target.value })}
                />
              </label>
              <label className="text-xs font-semibold text-slate-500">
                Son tarix (istəyə bağlı)
                <input
                  className="field mt-1"
                  type="datetime-local"
                  value={task.dueAt}
                  onChange={e => setTask({ ...task, dueAt: e.target.value })}
                />
              </label>
              <textarea
                className="field min-h-28 md:col-span-2"
                placeholder="Təsvir"
                aria-label="Təsvir"
                value={task.description}
                onChange={e =>
                  setTask({ ...task, description: e.target.value })
                }
              />
              {isAdmin && (
                <select
                  className="field md:col-span-2"
                  value={task.specialtyId ?? ""}
                  onChange={e =>
                    setTask({
                      ...task,
                      specialtyId: e.target.value
                        ? Number(e.target.value)
                        : null,
                    })
                  }
                >
                  <option value="">Hamıya (ümumi task)</option>
                  {(specialtyList.data ?? []).map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
              <div className="md:col-span-2">
                <p className="mb-2 text-xs font-semibold text-slate-500">
                  Kimə? (heç kim seçilməsə, hamıya)
                </p>
                <AssigneePicker
                  students={
                    (students.data ?? []) as {
                      id: number;
                      name: string | null;
                      email: string | null;
                    }[]
                  }
                  selected={task.assigneeIds}
                  onToggle={toggleAssignee}
                />
              </div>
              <div className="md:col-span-2">
                <p className="mb-2 text-xs font-semibold text-slate-500">
                  İcazə verilən fayl tipləri
                </p>
                <div className="flex flex-wrap gap-2">
                  {FILE_TYPE_PRESETS.map(ext => (
                    <button
                      key={ext}
                      type="button"
                      onClick={() => toggleType(ext)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold uppercase ${task.allowedTypes.includes(ext) ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-500"}`}
                    >
                      {ext}
                    </button>
                  ))}
                </div>
              </div>
              <div className="md:col-span-2">
                <p className="mb-2 text-xs font-semibold text-slate-500">
                  Qiymətləndirmə meyarları (istəyə bağlı, cəmi 10 bal)
                </p>
                <div className="space-y-2">
                  {task.rubric.map((r, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <input
                        className="field flex-1"
                        placeholder="Meyar"
                        aria-label={`${i + 1}-ci meyarın adı`}
                        maxLength={120}
                        value={r.label}
                        onChange={e =>
                          setCriterion(i, { label: e.target.value })
                        }
                      />
                      <input
                        className="field !w-20 shrink-0 text-center"
                        type="number"
                        min={1}
                        max={10}
                        aria-label={`${i + 1}-ci meyarın balı`}
                        value={r.max || ""}
                        onChange={e =>
                          setCriterion(i, { max: Number(e.target.value) })
                        }
                      />
                      <button
                        type="button"
                        className="danger"
                        onClick={() =>
                          setTask(t => ({
                            ...t,
                            rubric: t.rubric.filter((_, x) => x !== i),
                          }))
                        }
                      >
                        Çıxar
                      </button>
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex items-center gap-3">
                  <button
                    type="button"
                    className="secondary"
                    disabled={task.rubric.length >= 10}
                    onClick={() =>
                      setTask(t => ({
                        ...t,
                        rubric: [...t.rubric, { label: "", max: 1 }],
                      }))
                    }
                  >
                    <Plus size={14} />
                    Meyar əlavə et
                  </button>
                  {task.rubric.length > 0 && (
                    <span
                      className={`text-xs font-semibold ${rubricTotal === 10 ? "text-emerald-700" : "text-amber-700"}`}
                    >
                      Cəmi: {rubricTotal} / 10
                    </span>
                  )}
                </div>
              </div>
              <button
                className="primary"
                disabled={createTask.isPending}
                onClick={() =>
                  createTask.mutate({
                    ...task,
                    dueAt: task.dueAt ? localInputToIso(task.dueAt) : undefined,
                  })
                }
              >
                <Plus size={16} />
                {createTask.isPending ? "Yaradılır..." : "Yarat"}
              </button>
            </div>
          </DialogContent>
        </Dialog>
      )}
      {isStaff && (
        <Card className="p-6">
          <h3 className="font-bold">
            Arxivdəki tasklar (
            {
              ((allTasks.data ?? []) as { status: string }[]).filter(
                t => t.status === "archived"
              ).length
            }
            )
          </h3>
          <div className="mt-4 space-y-3">
            {(
              (allTasks.data ?? []) as {
                id: number;
                title: string;
                status: string;
              }[]
            )
              .filter(t => t.status === "archived")
              .map(t => (
                <div
                  key={t.id}
                  className="flex items-center justify-between rounded-xl bg-slate-50 p-4"
                >
                  <p className="font-semibold">{t.title}</p>
                  <div className="flex gap-2">
                    <button
                      onClick={() =>
                        setTaskStatus.mutate({ id: t.id, status: "active" })
                      }
                      className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700"
                    >
                      Bərpa et
                    </button>
                    <ConfirmButton
                      onConfirm={() => removeTask.mutate({ id: t.id })}
                      className="danger"
                      pending={
                        removeTask.isPending &&
                        removeTask.variables?.id === t.id
                      }
                    >
                      Sil
                    </ConfirmButton>
                  </div>
                </div>
              ))}
          </div>
        </Card>
      )}
    </section>
  );
}
