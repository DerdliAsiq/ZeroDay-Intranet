import { useState } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import {
  ArrowLeft,
  Download,
  FileUp,
  KeyRound,
  Plus,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import type { AppRouter } from "../../../../server/routers";
import ConfirmButton from "@/components/ConfirmButton";
import { Badge, Card, PageSkeleton, SkeletonLines } from "@/components/Panel";
import { dateToLocalInput, formatDateTime, localInputToIso } from "@/lib/dates";
import { trpc } from "@/lib/trpc";

type Outputs = inferRouterOutputs<AppRouter>["exams"];
type ParsePreview = Outputs["parseWord"];
type ExamDetail = Outputs["get"];

const STATUS: Record<
  string,
  { label: string; tone: "slate" | "green" | "amber" }
> = {
  draft: { label: "Qaralama", tone: "slate" },
  active: { label: "Aktiv", tone: "green" },
  closed: { label: "Bağlı", tone: "amber" },
};
const TYPE_LABEL: Record<string, string> = {
  single: "Tək seçimli",
  multiple: "Çox seçimli",
  true_false: "Doğru/Yanlış",
};
const LETTERS = "ABCDE";

type Form = {
  title: string;
  description: string;
  durationMin: string;
  opensAt: string;
  closesAt: string;
  passPercent: string;
  resultsMode: "immediate" | "manual";
  shuffle: boolean;
  allowedIps: string;
  specialtyId: number | null;
};

const EMPTY_FORM: Form = {
  title: "",
  description: "",
  durationMin: "60",
  opensAt: "",
  closesAt: "",
  passPercent: "50",
  resultsMode: "manual",
  shuffle: true,
  allowedIps: "",
  specialtyId: null,
};

function formFromExam(e: ExamDetail["exam"]): Form {
  return {
    title: e.title,
    description: e.description ?? "",
    durationMin: String(e.durationMin),
    opensAt: dateToLocalInput(e.opensAt),
    closesAt: dateToLocalInput(e.closesAt),
    passPercent: String(e.passPercent),
    resultsMode: e.resultsMode,
    shuffle: e.shuffle,
    allowedIps: (e.allowedIps ?? []).join("\n"),
    specialtyId: e.specialtyId,
  };
}

function formToInput(f: Form) {
  return {
    title: f.title.trim(),
    description: f.description.trim() || null,
    durationMin: Number(f.durationMin),
    opensAt: f.opensAt ? localInputToIso(f.opensAt) : null,
    closesAt: f.closesAt ? localInputToIso(f.closesAt) : null,
    passPercent: Number(f.passPercent),
    resultsMode: f.resultsMode,
    shuffle: f.shuffle,
    allowedIps: f.allowedIps
      .split(/[\n,]/)
      .map(s => s.trim())
      .filter(Boolean),
    specialtyId: f.specialtyId,
  };
}

function ExamForm({
  value,
  onChange,
  isAdmin,
  passPercentLocked = false,
}: {
  value: Form;
  onChange: (f: Form) => void;
  isAdmin: boolean;
  passPercentLocked?: boolean;
}) {
  const specialties = trpc.specialties.list.useQuery(undefined, {
    enabled: isAdmin,
  });
  const set = <K extends keyof Form>(k: K, v: Form[K]) =>
    onChange({ ...value, [k]: v });
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <input
        className="field md:col-span-2"
        placeholder="İmtahanın adı"
        value={value.title}
        onChange={e => set("title", e.target.value)}
      />
      <textarea
        className="field min-h-20 md:col-span-2"
        placeholder="Təsvir (istəyə bağlı)"
        value={value.description}
        onChange={e => set("description", e.target.value)}
      />
      <label className="text-xs font-semibold text-slate-500">
        Müddət (dəqiqə)
        <input
          className="field mt-1"
          type="number"
          min={1}
          max={600}
          value={value.durationMin}
          onChange={e => set("durationMin", e.target.value)}
        />
      </label>
      <label className="text-xs font-semibold text-slate-500">
        Keçid faizi (%) — məcburi
        <input
          className="field mt-1"
          type="number"
          min={1}
          max={100}
          value={value.passPercent}
          disabled={passPercentLocked}
          onChange={e => set("passPercent", e.target.value)}
        />
        {passPercentLocked && (
          <span className="mt-1 block font-normal text-amber-600">
            Nəticələr tələbələrə göstərildiyi üçün dəyişdirilə bilməz
          </span>
        )}
      </label>
      <label className="text-xs font-semibold text-slate-500">
        Başlama vaxtı (istəyə bağlı)
        <input
          className="field mt-1"
          type="datetime-local"
          value={value.opensAt}
          onChange={e => set("opensAt", e.target.value)}
        />
      </label>
      <label className="text-xs font-semibold text-slate-500">
        Bitmə vaxtı (istəyə bağlı)
        <input
          className="field mt-1"
          type="datetime-local"
          value={value.closesAt}
          onChange={e => set("closesAt", e.target.value)}
        />
      </label>
      <fieldset className="rounded-xl border border-slate-200 p-3 md:col-span-2">
        <legend className="px-1 text-xs font-semibold text-slate-500">
          Nəticə elanı
        </legend>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="radio"
              checked={value.resultsMode === "immediate"}
              onChange={() => set("resultsMode", "immediate")}
            />
            Dərhal (təhvildən sonra)
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              checked={value.resultsMode === "manual"}
              onChange={() => set("resultsMode", "manual")}
            />
            Mentor elan edəndə
          </label>
        </div>
      </fieldset>
      <label className="flex items-center gap-2 text-sm md:col-span-2">
        <input
          type="checkbox"
          checked={value.shuffle}
          onChange={e => set("shuffle", e.target.checked)}
        />
        Sualları və variantları hər tələbə üçün qarışdır
      </label>
      <label className="text-xs font-semibold text-slate-500 md:col-span-2">
        İcazə verilən IP-lər (istəyə bağlı, hər sətirdə bir: 10.0.5.0/24). Boş
        qalsa, hər yerdən daxil olmaq olar.
        <textarea
          className="field mt-1 min-h-16 font-mono text-xs"
          value={value.allowedIps}
          onChange={e => set("allowedIps", e.target.value)}
        />
      </label>
      {isAdmin && (
        <select
          className="field md:col-span-2"
          value={value.specialtyId ?? ""}
          onChange={e =>
            set("specialtyId", e.target.value ? Number(e.target.value) : null)
          }
        >
          <option value="">Hamıya (ümumi imtahan)</option>
          {(specialties.data ?? []).map(s => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function QuestionList({
  questions,
}: {
  questions: {
    type: string;
    text: string;
    options: string[];
    correct: number[];
    points?: number;
  }[];
}) {
  return (
    <ol className="space-y-3">
      {questions.map((q, i) => (
        <li key={i} className="rounded-xl bg-slate-50 p-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <b className="text-slate-900">{i + 1}.</b>
            <Badge tone="blue">{TYPE_LABEL[q.type] ?? q.type}</Badge>
            <span>{q.points ?? 1} bal</span>
          </div>
          <p className="mt-2 whitespace-pre-wrap text-sm font-semibold">
            {q.text}
          </p>
          <ul className="mt-2 grid grid-cols-1 gap-1 text-sm">
            {(q.type === "true_false" ? ["Doğru", "Yanlış"] : q.options).map(
              (o, j) => (
                <li
                  key={j}
                  className={
                    q.correct.includes(j)
                      ? "font-semibold text-emerald-700"
                      : "text-slate-600"
                  }
                >
                  {q.type === "true_false" ? "" : `${LETTERS[j]}) `}
                  {o}
                  {q.correct.includes(j) ? " ✓" : ""}
                </li>
              )
            )}
          </ul>
        </li>
      ))}
    </ol>
  );
}

function QuestionsSection({
  examId,
  detail,
  onSaved,
}: {
  examId: number;
  detail: ExamDetail;
  onSaved: () => void;
}) {
  const [preview, setPreview] = useState<ParsePreview | null>(null);
  const [fileName, setFileName] = useState("");
  const parse = trpc.exams.parseWord.useMutation({
    onSuccess: r => {
      setPreview(r);
      if (r.errors.length)
        toast.error(`${r.errors.length} səhv tapıldı — heç nə saxlanılmadı`);
    },
    onError: e => toast.error(e.message),
  });
  const save = trpc.exams.replaceQuestions.useMutation({
    onSuccess: r => {
      toast.success(`${r.count} sual saxlanıldı (cəmi ${r.maxScore} bal)`);
      setPreview(null);
      onSaved();
    },
    onError: e => toast.error(e.message),
  });
  const locked = detail.attemptCount > 0;

  const pick = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept =
      ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (file.size > 5_000_000) {
        toast.error("Fayl 5MB-dan böyük ola bilməz");
        return;
      }
      setFileName(file.name);
      parse.mutate({
        fileName: file.name,
        fileData: await readFileAsDataUrl(file),
      });
    };
    input.click();
  };

  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-bold">
            Suallar ({detail.questions.length}) — cəmi {detail.maxScore} bal
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Tək/çox seçimli suallar 5 variantlı (A–E), bir də Doğru/Yanlış
            sualları.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="/imtahan-sablon.docx"
            download
            className="flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download size={15} />
            Word şablonu
          </a>
          <button
            className="primary !py-2.5 !text-xs"
            disabled={locked || parse.isPending}
            onClick={pick}
          >
            <FileUp size={15} />
            {parse.isPending ? "Oxunur..." : "Word faylı yüklə"}
          </button>
        </div>
      </div>
      {locked && (
        <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-700">
          İmtahana başlanılıb — suallar artıq dəyişdirilə bilməz.
        </p>
      )}

      {preview && (
        <div className="mt-5 space-y-4 rounded-2xl border border-slate-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold">Ön baxış: {fileName}</p>
            <button
              className="text-xs font-semibold text-slate-500 hover:underline"
              onClick={() => setPreview(null)}
            >
              Bağla
            </button>
          </div>
          {preview.errors.length > 0 ? (
            <div className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">
              <p className="font-bold">
                Səhvlər ({preview.errors.length}) — faylı düzəldib yenidən
                yükləyin:
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {preview.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </div>
          ) : (
            <>
              <p className="text-sm text-slate-600">
                {preview.summary.total} sual: {preview.summary.single} tək
                seçimli, {preview.summary.multiple} çox seçimli,{" "}
                {preview.summary.trueFalse} Doğru/Yanlış — cəmi{" "}
                {preview.summary.maxScore} bal.
                {detail.questions.length > 0 && (
                  <b className="text-amber-700">
                    {" "}
                    Mövcud {detail.questions.length} sual əvəz olunacaq.
                  </b>
                )}
              </p>
              {preview.warnings.length > 0 && (
                <ul className="list-disc space-y-1 rounded-xl bg-amber-50 p-4 pl-8 text-xs text-amber-700">
                  {preview.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
              <QuestionList questions={preview.questions} />
              <button
                className="primary"
                disabled={save.isPending}
                onClick={() =>
                  save.mutate({ id: examId, questions: preview.questions })
                }
              >
                {save.isPending
                  ? "Saxlanılır..."
                  : `${preview.summary.total} sualı saxla`}
              </button>
            </>
          )}
        </div>
      )}

      {!preview &&
        (detail.questions.length > 0 ? (
          <div className="mt-5">
            <QuestionList questions={detail.questions} />
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-slate-400">
            Hələ sual yoxdur — Word şablonunu yükləyib doldurun.
          </p>
        ))}
    </Card>
  );
}

function ResultsSection({
  examId,
  detail,
  onChanged,
}: {
  examId: number;
  detail: ExamDetail;
  onChanged: () => void;
}) {
  const results = trpc.exams.results.useQuery({ id: examId });
  const announce = trpc.exams.setResultsVisible.useMutation({
    onSuccess: (_r, v) => {
      toast.success(
        v.visible ? "Nəticələr elan olundu" : "Nəticələr gizlədildi"
      );
      onChanged();
      results.refetch();
    },
    onError: e => toast.error(e.message),
  });
  const s = results.data?.summary;
  const manual = detail.exam.resultsMode === "manual";
  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-bold">Nəticələr</h3>
          <p className="mt-1 text-xs text-slate-500">
            Keçid faizi: {detail.exam.passPercent}% · Elan:{" "}
            {manual
              ? detail.exam.resultsVisible
                ? "elan olunub"
                : "hələ elan olunmayıb"
              : "dərhal (tələbə təhvildən sonra görür)"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            className="flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            onClick={() => results.refetch()}
          >
            <RefreshCw size={14} />
            Yenilə
          </button>
          {manual &&
            (detail.exam.resultsVisible ? (
              <button
                className="rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-semibold text-slate-700"
                disabled={announce.isPending}
                onClick={() => announce.mutate({ id: examId, visible: false })}
              >
                Nəticələri gizlət
              </button>
            ) : (
              <ConfirmButton
                className="primary !py-2.5 !text-xs"
                confirmText="Bəli, elan et"
                pendingText="Elan olunur..."
                pending={announce.isPending}
                onConfirm={() => announce.mutate({ id: examId, visible: true })}
              >
                Nəticələri elan et
              </ConfirmButton>
            ))}
        </div>
      </div>
      {manual && !detail.exam.resultsVisible && (
        <p className="mt-3 text-xs text-slate-500">
          Elan edəndən sonra keçid faizi kilidlənir.
        </p>
      )}
      {results.isPending ? (
        <SkeletonLines />
      ) : results.isError ? (
        <p className="py-8 text-center text-sm text-rose-600">
          {results.error.message}
        </p>
      ) : (
        <>
          {s && (
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
              {(
                [
                  ["Cəhd", `${s.attempts}`],
                  ["Davam edir", `${s.inProgress}`],
                  ["Keçdi", `${s.passed}`],
                  ["Keçmədi", `${s.failed}`],
                  ["Keçid faizi", s.passRate === null ? "—" : `${s.passRate}%`],
                  [
                    "Orta nəticə",
                    s.averagePercent === null ? "—" : `${s.averagePercent}%`,
                  ],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">{label}</p>
                  <p className="mt-1 text-xl font-bold">{value}</p>
                </div>
              ))}
            </div>
          )}
          {s && s.highestPercent !== null && (
            <p className="mt-2 text-xs text-slate-500">
              Ən yüksək: {s.highestPercent}% · Ən aşağı: {s.lowestPercent}%
            </p>
          )}
          <div className="mt-5 overflow-x-auto">
            <table className="stack-table w-full min-w-[640px] text-left text-sm">
              <thead className="text-xs text-slate-400">
                <tr>
                  <th className="pb-3">Tələbə</th>
                  <th className="pb-3">Vəziyyət</th>
                  <th className="pb-3">Bal</th>
                  <th className="pb-3">Faiz</th>
                  <th className="pb-3">Nəticə</th>
                  <th className="pb-3">Təhvil</th>
                  <th className="pb-3">IP</th>
                </tr>
              </thead>
              <tbody>
                {(results.data?.attempts ?? []).map(a => (
                  <tr key={a.id} className="border-t border-slate-100">
                    <td className="py-3 font-semibold">
                      {a.studentName ?? a.studentUsername ?? `#${a.studentId}`}
                    </td>
                    <td data-label="Vəziyyət">
                      {a.status === "finished" ? (
                        <Badge tone="slate">Bitib</Badge>
                      ) : (
                        <Badge tone="blue">Davam edir</Badge>
                      )}
                    </td>
                    <td data-label="Bal">
                      {a.result
                        ? `${a.result.score}/${a.result.maxScore}`
                        : "—"}
                    </td>
                    <td data-label="Faiz">
                      {a.result ? `${a.result.percent}%` : "—"}
                    </td>
                    <td data-label="Nəticə">
                      {a.result ? (
                        a.result.passed ? (
                          <Badge tone="green">Keçdi</Badge>
                        ) : (
                          <Badge tone="red">Keçmədi</Badge>
                        )
                      ) : (
                        "—"
                      )}
                    </td>
                    <td data-label="Təhvil" className="text-xs text-slate-500">
                      {formatDateTime(a.submittedAt)}
                    </td>
                    <td
                      data-label="IP"
                      className="font-mono text-xs text-slate-400"
                    >
                      {a.ip ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {results.data?.attempts.length === 0 && (
              <p className="py-8 text-center text-sm text-slate-400">
                Hələ heç kim imtahana başlamayıb.
              </p>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

function ExamDetailView({
  examId,
  isAdmin,
  onBack,
}: {
  examId: number;
  isAdmin: boolean;
  onBack: () => void;
}) {
  const utils = trpc.useUtils();
  const detail = trpc.exams.get.useQuery({ id: examId });
  const [form, setForm] = useState<Form | null>(null);
  const [code, setCode] = useState("");
  const refresh = () => {
    detail.refetch();
    utils.exams.list.invalidate();
  };
  const update = trpc.exams.update.useMutation({
    onSuccess: () => {
      toast.success("Yadda saxlanıldı");
      setForm(null);
      refresh();
    },
    onError: e => toast.error(e.message),
  });
  const setAccessCode = trpc.exams.setAccessCode.useMutation({
    onSuccess: () => {
      toast.success("İmtahan şifrəsi təyin edildi");
      setCode("");
      refresh();
    },
    onError: e => toast.error(e.message),
  });
  const setStatus = trpc.exams.setStatus.useMutation({
    onSuccess: () => {
      toast.success("Vəziyyət yeniləndi");
      refresh();
    },
    onError: e => toast.error(e.message),
  });
  const remove = trpc.exams.remove.useMutation({
    onSuccess: () => {
      toast.success("İmtahan silindi");
      utils.exams.list.invalidate();
      onBack();
    },
    onError: e => toast.error(e.message),
  });

  if (detail.isPending) return <PageSkeleton />;
  if (detail.isError)
    return (
      <Card className="p-10 text-center text-sm text-rose-600">
        {detail.error.message}
      </Card>
    );
  const d = detail.data;
  const e = d.exam;
  const st = STATUS[e.status];
  const editing = form ?? formFromExam(e);
  const modeChangeWarning =
    form &&
    e.resultsMode === "manual" &&
    form.resultsMode === "immediate" &&
    d.attemptCount > 0;

  return (
    <div className="space-y-6">
      <button
        className="flex items-center gap-2 text-sm font-semibold text-slate-500 hover:text-slate-900"
        onClick={onBack}
      >
        <ArrowLeft size={16} />
        Bütün imtahanlar
      </button>

      <Card className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold">{e.title}</h2>
              <Badge tone={st.tone}>{st.label}</Badge>
            </div>
            <p className="mt-2 text-sm text-slate-500">
              {d.questions.length} sual · {d.maxScore} bal · {e.durationMin} dəq
              · keçid {e.passPercent}% · {d.attemptCount} cəhd
            </p>
            <p className="mt-1 text-xs text-slate-400">
              İmtahan vaxtı: {formatDateTime(e.opensAt)} →{" "}
              {formatDateTime(e.closesAt)}
              {e.allowedIps?.length ? ` · IP: ${e.allowedIps.join(", ")}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {e.status !== "active" && (
              <button
                className="primary !py-2.5 !text-xs"
                disabled={setStatus.isPending}
                onClick={() =>
                  setStatus.mutate({ id: examId, status: "active" })
                }
              >
                Aktivləşdir
              </button>
            )}
            {e.status === "active" && (
              <ConfirmButton
                className="rounded-xl bg-amber-100 px-4 py-2.5 text-xs font-semibold text-amber-800"
                confirmText="Bəli, bağla"
                pendingText="Bağlanır..."
                pending={setStatus.isPending}
                onConfirm={() =>
                  setStatus.mutate({ id: examId, status: "closed" })
                }
              >
                İmtahanı bağla
              </ConfirmButton>
            )}
            {e.status !== "draft" && d.attemptCount === 0 && (
              <button
                className="rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-semibold text-slate-700"
                onClick={() =>
                  setStatus.mutate({ id: examId, status: "draft" })
                }
              >
                Qaralamaya qaytar
              </button>
            )}
            {(e.status === "closed" || d.attemptCount === 0) && (
              <ConfirmButton
                className="rounded-xl bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700"
                confirmText={
                  d.attemptCount
                    ? "Bəli, nəticələrlə silinsin"
                    : "Bəli, silinsin"
                }
                pending={remove.isPending}
                onConfirm={() => remove.mutate({ id: examId })}
              >
                Sil
              </ConfirmButton>
            )}
          </div>
        </div>
        {e.status === "active" && (
          <p className="mt-3 text-xs text-slate-500">
            Bağlananda davam edən cəhdlər avtomatik bitirilir.
          </p>
        )}
      </Card>

      <Card className="p-6">
        <div className="flex items-center gap-2">
          <KeyRound size={18} className="text-emerald-600" />
          <h3 className="font-bold">İmtahan şifrəsi</h3>
          {e.hasAccessCode ? (
            <Badge>Təyin edilib</Badge>
          ) : (
            <Badge tone="amber">Təyin edilməyib</Badge>
          )}
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Şifrəni yalnız imtahan otağında deyin. Sistem şifrəni saxlamır (yalnız
          yoxlayır) — onu özünüz yadda saxlayın. Dəyişsəniz, başlamış cəhdlər
          təsirlənmir.
        </p>
        <div className="mt-4 flex max-w-md gap-2">
          <input
            className="field"
            type="text"
            autoComplete="off"
            placeholder={
              e.hasAccessCode
                ? "Yeni şifrə (ən azı 6 simvol)"
                : "Şifrə (ən azı 6 simvol)"
            }
            value={code}
            onChange={ev => setCode(ev.target.value)}
          />
          <button
            className="primary shrink-0"
            disabled={code.trim().length < 6 || setAccessCode.isPending}
            onClick={() => setAccessCode.mutate({ id: examId, code })}
          >
            Təyin et
          </button>
        </div>
      </Card>

      <QuestionsSection examId={examId} detail={d} onSaved={refresh} />

      <Card className="p-6">
        <h3 className="font-bold">Parametrlər</h3>
        <div className="mt-4">
          <ExamForm
            value={editing}
            onChange={setForm}
            isAdmin={isAdmin}
            passPercentLocked={d.passPercentLocked}
          />
        </div>
        {modeChangeWarning && (
          <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-700">
            Diqqət: "Dərhal" rejiminə keçəndə imtahanı bitirmiş tələbələr
            nəticəni dərhal görəcək.
          </p>
        )}
        {form && (
          <div className="mt-4 flex gap-2">
            <button
              className="primary"
              disabled={update.isPending}
              onClick={() =>
                update.mutate({ id: examId, ...formToInput(form) })
              }
            >
              Yadda saxla
            </button>
            <button
              className="rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600"
              onClick={() => setForm(null)}
            >
              Ləğv et
            </button>
          </div>
        )}
      </Card>

      {e.status !== "draft" && (
        <ResultsSection examId={examId} detail={d} onChanged={refresh} />
      )}
    </div>
  );
}

// Seçilmiş imtahan URL-də saxlanılır (#/imtahanlar/5): yeniləyəndə və "Geri" ilə itmir.
export default function ExamsStaff({
  isAdmin,
  selectedId: selected,
  onSelect: setSelected,
}: {
  isAdmin: boolean;
  selectedId: number | null;
  onSelect: (id: number | null) => void;
}) {
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [creating, setCreating] = useState(false);
  const list = trpc.exams.list.useQuery();
  const create = trpc.exams.create.useMutation({
    onSuccess: exam => {
      toast.success(
        "İmtahan yaradıldı — indi sualları yükləyin və şifrə təyin edin"
      );
      setForm(EMPTY_FORM);
      setCreating(false);
      list.refetch();
      setSelected(exam.id);
    },
    onError: e => toast.error(e.message),
  });

  if (selected !== null)
    return (
      <ExamDetailView
        examId={selected}
        isAdmin={isAdmin}
        onBack={() => setSelected(null)}
      />
    );
  const exams = list.data?.role === "staff" ? list.data.exams : [];

  return (
    <div className="space-y-6">
      <Card className="p-6">
        <div className="flex items-center justify-between">
          <h3 className="font-bold">Yeni imtahan</h3>
          {!creating && (
            <button
              className="primary !py-2.5 !text-xs"
              onClick={() => setCreating(true)}
            >
              <Plus size={15} />
              İmtahan yarat
            </button>
          )}
        </div>
        {creating && (
          <div className="mt-4 space-y-4">
            <ExamForm value={form} onChange={setForm} isAdmin={isAdmin} />
            <div className="flex gap-2">
              <button
                className="primary"
                disabled={create.isPending}
                onClick={() => create.mutate(formToInput(form))}
              >
                Yarat
              </button>
              <button
                className="rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600"
                onClick={() => setCreating(false)}
              >
                Ləğv et
              </button>
            </div>
          </div>
        )}
      </Card>

      <Card className="p-6">
        <h3 className="font-bold">İmtahanlar</h3>
        {list.isPending ? (
          <SkeletonLines />
        ) : list.isError ? (
          <p className="py-8 text-center text-sm text-rose-600">
            {list.error.message}
          </p>
        ) : exams.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400">
            Hələ imtahan yoxdur.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {exams.map(e => (
              <button
                key={e.id}
                onClick={() => setSelected(e.id)}
                className="flex w-full flex-col gap-2 rounded-xl bg-slate-50 p-4 text-left hover:bg-emerald-50 md:flex-row md:items-center md:justify-between"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <b>{e.title}</b>
                    <Badge tone={STATUS[e.status].tone}>
                      {STATUS[e.status].label}
                    </Badge>
                    {!e.hasAccessCode && (
                      <Badge tone="amber">Şifrə yoxdur</Badge>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {e.questionCount} sual · {e.maxScore} bal · {e.durationMin}{" "}
                    dəq · keçid {e.passPercent}% ·{" "}
                    {e.resultsMode === "immediate"
                      ? "nəticə dərhal"
                      : "nəticə elan ediləndə"}
                  </p>
                </div>
                <span className="text-xs text-slate-500">
                  {e.attemptCount} cəhd
                </span>
              </button>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
