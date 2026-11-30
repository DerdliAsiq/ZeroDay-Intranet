import { useState } from "react";
import { toast } from "sonner";
import { Card, PageSkeleton } from "@/components/Panel";
import { trpc } from "@/lib/trpc";

export type TabId =
  | "overview"
  | "tasks"
  | "schedule"
  | "exams"
  | "manage"
  | "users"
  | "account";

export type PageProps = {
  isStaff: boolean;
  isAdmin: boolean;
  navigate: (tab: TabId, param?: string | number | null) => void;
};

export const FILE_TYPE_PRESETS = [
  "pdf",
  "doc",
  "docx",
  "zip",
  "txt",
  "md",
  "png",
  "jpg",
  "py",
  "js",
  "ts",
];
export const DEFAULT_ALLOWED_TYPES = [
  "pdf",
  "docx",
  "zip",
  "txt",
  "md",
  "png",
  "jpg",
];

export type SubmissionRow = {
  id: number;
  studentId: number;
  taskId: number;
  fileName: string | null;
  note: string | null;
  status: string;
  grade: number | null;
  studentName: string | null;
  studentEmail: string | null;
};

// İcmal / Tapşırıqlar / Cədvəl / İdarəetmə eyni dashboard sorğusunu paylaşır (React Query keşi).
// Yüklənmə və xəta vəziyyəti üçün ortaq görünüş.
export function DashFallback({
  dash,
}: {
  dash: { isPending: boolean; isError: boolean; refetch: () => unknown };
}) {
  if (dash.isPending) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" role="status" aria-label="Yüklənir">
        {[0, 1, 2, 3].map(i => (
          <Card key={i} className="p-5">
            <div className="h-4 w-24 animate-pulse rounded bg-slate-100" />
            <div className="mt-5 h-8 w-16 animate-pulse rounded bg-slate-100" />
          </Card>
        ))}
        <div className="sm:col-span-2 xl:col-span-4"><PageSkeleton cards={2} /></div>
      </div>
    );
  }
  return (
    <Card className="p-10 text-center">
      <p className="font-bold">Məlumat yüklənmədi</p>
      <p className="mt-2 text-sm text-slate-500">
        Bağlantını yoxlayıb yenidən cəhd edin.
      </p>
      <button className="primary mx-auto mt-4" onClick={() => dash.refetch()}>
        Yenidən cəhd et
      </button>
    </Card>
  );
}

export function useRefreshLists() {
  const utils = trpc.useUtils();
  return () => {
    utils.dashboard.invalidate();
    utils.tasks.listAll.invalidate();
    utils.lessons.listAll.invalidate();
    utils.submissions.list.invalidate();
  };
}

export function dataUrlToBlob(dataUrl: string): Blob | null {
  // Boş (0 bayt) fayl FileReader-dən "data:" kimi gəlir.
  if (dataUrl === "data:") return new Blob([], { type: "application/octet-stream" });
  const m = /^data:[^,]*;base64,([A-Za-z0-9+/]*={0,2})$/.exec(dataUrl);
  if (!m) return null;
  const bin = atob(m[1]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: "application/octet-stream" });
}

export function DownloadButton({
  id,
  fileName,
}: {
  id: number;
  fileName: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const utils = trpc.useUtils();
  const run = async () => {
    setBusy(true);
    try {
      const d = await utils.client.submissions.download.query({ id });
      // Serverdən gələn mətni heç vaxt birbaşa href etmirik ("javascript:" XSS idi):
      // yalnız base64 data URL-i baytlara çevirib Blob kimi yükləyirik.
      const blob = dataUrlToBlob(String(d.fileData ?? ""));
      if (!blob) throw new Error("Fayl zədəlidir və ya formatı yanlışdır");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = d.fileName || fileName || "fayl";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Yükləmə alınmadı");
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      onClick={run}
      disabled={busy}
      className="font-semibold text-emerald-700 hover:underline disabled:opacity-50"
    >
      {busy ? "Hazırlanır..." : fileName || "Faylı yüklə"}
    </button>
  );
}
