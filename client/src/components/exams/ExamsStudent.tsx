import { useEffect, useRef, useState } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import { ArrowLeft, Clock3, KeyRound, Lock } from "lucide-react";
import { toast } from "sonner";
import type { AppRouter } from "../../../../server/routers";
import ConfirmButton from "@/components/ConfirmButton";
import { Badge, Card, PageSkeleton } from "@/components/Panel";
import { formatDateTime, remainingMs } from "@/lib/dates";
import { createLatestQueue } from "@/lib/latestQueue";
import { trpc } from "@/lib/trpc";

type Outputs = inferRouterOutputs<AppRouter>["exams"];
type ExamResult = NonNullable<Outputs["attempt"]["result"]>;
const LETTERS = "ABCDE";

// "73.3% (22/30) — Keçdi"
export function ResultLine({
  result,
  big = false,
}: {
  result: ExamResult;
  big?: boolean;
}) {
  return (
    <p
      className={`${big ? "text-3xl" : "text-sm"} font-bold ${result.passed ? "text-emerald-700" : "text-rose-700"}`}
    >
      {result.percent}% ({result.score}/{result.maxScore}) —{" "}
      {result.passed ? "Keçdi" : "Keçmədi"}
    </p>
  );
}

function formatRemaining(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

type SaveState = "saving" | "saved" | "error";
type AnswerInput = {
  examId: number;
  questionId: number;
  answer: { choices: number[] };
};

function ExamRunner({
  examId,
  onExit,
}: {
  examId: number;
  onExit: () => void;
}) {
  const utils = trpc.useUtils();
  const attempt = trpc.exams.attempt.useQuery(
    { examId },
    { refetchOnWindowFocus: false }
  );
  const [answers, setAnswers] = useState<Record<string, number[]>>({});
  const [saveState, setSaveState] = useState<Record<string, SaveState>>({});
  const [now, setNow] = useState(Date.now());
  const initialized = useRef(false);
  const autoSubmitted = useRef(false);

  // Yalnız bağlantı xətasında təkrar (server rəddində data var); upsert olduğu üçün təhlükəsizdir.
  // shortcut: bir neçə saniyədən uzun kəsintidə cavab "Saxlanılmadı" qalır.
  const save = trpc.exams.saveAnswer.useMutation({
    retry: (failures, e) => failures < 2 && !e.data,
  });
  const submit = trpc.exams.submit.useMutation({
    onSuccess: () => {
      utils.exams.list.invalidate();
      attempt.refetch();
    },
    onError: e => {
      toast.error(e.message);
      attempt.refetch();
    },
  });

  const data = attempt.data;
  const inProgress = data?.status === "in_progress";

  // Bir sualın cavabları sırayla gedir: örtüşən sorğular köhnə seçimi yenisinin üstünə yaza bilirdi.
  const [queue] = useState(
    (): ReturnType<typeof createLatestQueue<AnswerInput>> =>
      createLatestQueue<AnswerInput>(async (key, input) => {
        const q = String(input.questionId);
        try {
          await save.mutateAsync(input);
          if (!queue.pending(key)) setSaveState(s => ({ ...s, [q]: "saved" }));
        } catch (e) {
          const err = e as { message: string; data?: { code?: string } | null };
          setSaveState(s => ({ ...s, [q]: "error" }));
          toast.error(err.message);
          if (err.data?.code === "BAD_REQUEST") attempt.refetch();
        }
      })
  );
  const [flushing, setFlushing] = useState(false);
  const submitting = flushing || submit.isPending;
  // Təhvildən əvvəl yoldakı cavabları gözləyirik; ən çox 3 saniyə ki, ilişən sorğu təhvili saxlamasın.
  const flushAndSubmit = async () => {
    setFlushing(true);
    await Promise.race([
      queue.idle(),
      new Promise(r => window.setTimeout(r, 3000)),
    ]);
    submit.mutate({ examId }, { onSettled: () => setFlushing(false) });
  };

  useEffect(() => {
    if (!data) return;
    if (!initialized.current && data.status === "in_progress") {
      initialized.current = true;
      setAnswers(
        Object.fromEntries(
          Object.entries(
            data.answers as Record<string, { choices: number[] }>
          ).map(([k, v]) => [k, v.choices ?? []])
        )
      );
    }
  }, [data]);

  useEffect(() => {
    if (!inProgress) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("beforeunload", warn);
    };
  }, [inProgress]);

  // Render zamanı hesablanır: effekt ilə gec hesablansa, saatı irəlidə olan brauzer imtahanı
  // açılan kimi təhvil verərdi.
  const remaining = data
    ? remainingMs(data.deadlineAt, data.serverNow, attempt.dataUpdatedAt, now)
    : 0;

  useEffect(() => {
    if (inProgress && remaining <= 0 && !autoSubmitted.current) {
      autoSubmitted.current = true;
      toast.info("Vaxt bitdi — cavablarınız təhvil verilir");
      flushAndSubmit();
    }
  }, [inProgress, remaining, examId, submit]);

  if (attempt.isPending) return <PageSkeleton />;
  if (attempt.isError)
    return (
      <Card className="p-10 text-center text-sm text-rose-600">
        {attempt.error.message}
      </Card>
    );
  const d = attempt.data;

  if (d.status !== "in_progress") {
    return (
      <Card className="mx-auto max-w-xl p-8 text-center">
        <h2 className="text-xl font-bold">{d.exam.title}</h2>
        <p className="mt-2 text-sm text-slate-500">İmtahan təhvil verildi.</p>
        <div className="mt-6">
          {d.result ? (
            <ResultLine result={d.result} big />
          ) : (
            <p className="font-semibold text-slate-700">
              Nəticə hələ elan olunmayıb.
            </p>
          )}
          <p className="mt-2 text-xs text-slate-400">
            Keçid faizi: {d.exam.passPercent}%
          </p>
        </div>
        <button className="primary mx-auto mt-8" onClick={onExit}>
          İmtahanlara qayıt
        </button>
      </Card>
    );
  }

  const choose = (questionId: number, type: string, index: number) => {
    const key = String(questionId);
    const current = answers[key] ?? [];
    const next =
      type === "multiple"
        ? current.includes(index)
          ? current.filter(x => x !== index)
          : [...current, index].sort((a, b) => a - b)
        : [index];
    setAnswers(a => ({ ...a, [key]: next }));
    setSaveState(s => ({ ...s, [key]: "saving" }));
    queue.push(`${examId}:${questionId}`, {
      examId,
      questionId,
      answer: { choices: next },
    });
  };

  const answered = d.questions.filter(
    q => (answers[String(q.id)] ?? []).length > 0
  ).length;
  const unanswered = d.questions.length - answered;
  const lowTime = remaining < 5 * 60_000;

  return (
    <div className="space-y-6">
      <div className="sticky top-16 z-10 -mx-1 md:top-20 rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-sm backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-bold">{d.exam.title}</p>
            <p className="text-xs text-slate-500">
              Cavablandırılıb: {answered}/{d.questions.length} · cavablar
              avtomatik saxlanılır
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span
              className={`flex items-center gap-2 rounded-xl px-3 py-2 font-mono text-lg font-bold ${lowTime ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-800"}`}
            >
              <Clock3 size={18} />
              {formatRemaining(remaining)}
            </span>
            <ConfirmButton
              className="primary"
              confirmText={
                unanswered
                  ? `${unanswered} cavabsız sual var — yenə də təhvil ver`
                  : "Bəli, təhvil ver"
              }
              pendingText="Təhvil verilir..."
              pending={submitting}
              onConfirm={flushAndSubmit}
            >
              Təhvil ver
            </ConfirmButton>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {d.questions.map((q, i) => {
            const done = (answers[String(q.id)] ?? []).length > 0;
            return (
              <button
                key={q.id}
                type="button"
                aria-label={`Sual ${i + 1}${done ? " (cavablandırılıb)" : ""}`}
                onClick={() =>
                  document
                    .getElementById(`q-${q.id}`)
                    ?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
                className={`grid size-8 place-items-center rounded-lg text-xs font-bold ${done ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-500"}`}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      </div>

      {d.questions.map((q, i) => {
        const key = String(q.id);
        const chosen = answers[key] ?? [];
        const state = saveState[key];
        return (
          <Card key={q.id} className="p-6">
            <div
              id={`q-${q.id}`}
              className="scroll-mt-56 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500"
            >
              <span>
                <b className="text-slate-900">Sual {i + 1}</b> · {q.points} bal
                ·{" "}
                {q.type === "multiple"
                  ? "bir neçə cavab seçin"
                  : "bir cavab seçin"}
              </span>
              <span
                className={
                  state === "error" ? "text-rose-600" : "text-slate-400"
                }
              >
                {state === "saving"
                  ? "Saxlanılır..."
                  : state === "saved"
                    ? "Saxlanıldı ✓"
                    : state === "error"
                      ? "Saxlanılmadı"
                      : ""}
              </span>
            </div>
            <p className="mt-3 whitespace-pre-wrap font-semibold">{q.text}</p>
            <div className="mt-4 grid grid-cols-1 gap-2">
              {q.options.map((o, j) => {
                const selected = chosen.includes(o.index);
                return (
                  <label
                    key={o.index}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm transition ${selected ? "border-emerald-400 bg-emerald-50" : "border-slate-200 hover:bg-slate-50"}`}
                  >
                    <input
                      type={q.type === "multiple" ? "checkbox" : "radio"}
                      name={`q-${q.id}`}
                      className="mt-0.5"
                      checked={selected}
                      disabled={submitting}
                      onChange={() => choose(q.id, q.type, o.index)}
                    />
                    <span>
                      {q.type === "true_false" ? (
                        ""
                      ) : (
                        <b className="mr-1">{LETTERS[j]})</b>
                      )}
                      {o.text}
                    </span>
                  </label>
                );
              })}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

// Açıq imtahan URL-də saxlanılır (#/imtahanlar/5): səhifə yenilənəndə tələbə birbaşa imtahana qayıdır.
export default function ExamsStudent({
  activeExamId: active,
  onOpen: setActive,
}: {
  activeExamId: number | null;
  onOpen: (id: number | null) => void;
}) {
  const list = trpc.exams.list.useQuery();
  const [codes, setCodes] = useState<Record<number, string>>({});
  const start = trpc.exams.start.useMutation({
    onSuccess: (r, v) => {
      if (r.resumed) toast.info("İmtahana davam edirsiniz");
      setCodes(c => ({ ...c, [v.examId]: "" }));
      setActive(v.examId);
    },
    onError: e => toast.error(e.message),
  });

  if (active !== null) {
    return (
      <div className="space-y-4">
        <button
          className="flex items-center gap-2 text-sm font-semibold text-slate-500 hover:text-slate-900"
          onClick={() => {
            setActive(null);
            list.refetch();
          }}
        >
          <ArrowLeft size={16} />
          İmtahanlar
        </button>
        <ExamRunner
          examId={active}
          onExit={() => {
            setActive(null);
            list.refetch();
          }}
        />
      </div>
    );
  }

  if (list.isPending) return <PageSkeleton />;
  if (list.isError)
    return (
      <Card className="p-10 text-center text-sm text-rose-600">
        {list.error.message}
      </Card>
    );
  const exams = list.data.role === "student" ? list.data.exams : [];
  if (exams.length === 0)
    return (
      <Card className="p-10 text-center text-sm text-slate-400">
        Hələ imtahan yoxdur.
      </Card>
    );

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {exams.map(e => {
        const a = e.attempt;
        const now = Date.now();
        const notYet = e.opensAt && new Date(e.opensAt).getTime() > now;
        return (
          <Card key={e.id} className="flex flex-col p-6">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-bold">{e.title}</h3>
              {a?.status === "finished" ? (
                <Badge tone="slate">Təhvil verilib</Badge>
              ) : a ? (
                <Badge tone="blue">Davam edir</Badge>
              ) : e.open ? (
                <Badge>Açıqdır</Badge>
              ) : notYet ? (
                <Badge tone="amber">Hələ başlamayıb</Badge>
              ) : (
                <Badge tone="slate">Bağlıdır</Badge>
              )}
            </div>
            {e.description && (
              <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">
                {e.description}
              </p>
            )}
            <p className="mt-3 text-xs text-slate-500">
              {e.questionCount} sual · {e.durationMin} dəqiqə · keçid faizi{" "}
              {e.passPercent}%
            </p>
            {(e.opensAt || e.closesAt) && (
              <p className="mt-1 text-xs text-slate-400">
                {formatDateTime(e.opensAt)} → {formatDateTime(e.closesAt)}
              </p>
            )}

            <div className="mt-5 flex-1" />
            {a?.status === "finished" ? (
              <div className="rounded-xl bg-slate-50 p-4">
                {a.result ? (
                  <ResultLine result={a.result} />
                ) : (
                  <p className="text-sm font-semibold text-slate-600">
                    Nəticə hələ elan olunmayıb.
                  </p>
                )}
              </div>
            ) : a ? (
              <button
                className="primary"
                disabled={start.isPending}
                onClick={() => start.mutate({ examId: e.id, code: "" })}
              >
                İmtahana davam et
              </button>
            ) : e.open ? (
              <div className="space-y-2">
                <p className="flex items-center gap-2 text-xs text-slate-500">
                  <KeyRound size={14} />
                  Şifrəni imtahan otağında müəllim deyəcək. Başlayan kimi vaxt
                  gedir.
                </p>
                <div className="flex gap-2">
                  <input
                    className="field"
                    type="password"
                    autoComplete="off"
                    placeholder="İmtahan şifrəsi"
                    value={codes[e.id] ?? ""}
                    onChange={ev =>
                      setCodes(c => ({ ...c, [e.id]: ev.target.value }))
                    }
                    onKeyDown={ev => {
                      if (
                        ev.key === "Enter" &&
                        !start.isPending &&
                        (codes[e.id] ?? "").trim()
                      )
                        start.mutate({ examId: e.id, code: codes[e.id] });
                    }}
                  />
                  <button
                    className="primary shrink-0"
                    disabled={start.isPending || !(codes[e.id] ?? "").trim()}
                    onClick={() =>
                      start.mutate({ examId: e.id, code: codes[e.id] ?? "" })
                    }
                  >
                    Başla
                  </button>
                </div>
              </div>
            ) : (
              <p className="flex items-center gap-2 text-sm text-slate-400">
                <Lock size={14} />
                {notYet ? "İmtahan hələ başlamayıb" : "İmtahan bağlıdır"}
              </p>
            )}
          </Card>
        );
      })}
    </div>
  );
}
