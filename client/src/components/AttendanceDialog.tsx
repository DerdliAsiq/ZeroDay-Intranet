import { useState } from "react";
import { toast } from "sonner";
import { SkeletonLines } from "@/components/Panel";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";

export type AttendanceLesson = {
  id: number;
  title: string;
  startsAt: Date | string;
};

type Row = {
  id: number;
  name: string | null;
  coming: boolean;
  present: boolean | null;
};

export default function AttendanceDialog({
  lesson,
  onClose,
}: {
  lesson: AttendanceLesson | null;
  onClose: () => void;
}) {
  // gcTime 0: hər açılışda təzə siyahı, köhnə keşdən işarələr yüklənməsin.
  const rows = trpc.lessons.attendance.useQuery(
    { id: lesson?.id ?? 0 },
    { enabled: lesson !== null, gcTime: 0 }
  );
  const started = lesson
    ? new Date(lesson.startsAt).getTime() <= Date.now()
    : false;

  return (
    <Dialog open={lesson !== null} onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto bg-white sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Yoklama: {lesson?.title}</DialogTitle>
          <DialogDescription>
            {started
              ? "Dərsdə olanları işarələyin və yadda saxlayın."
              : "Dərs başlayandan sonra yoklama aparmaq olar."}
          </DialogDescription>
        </DialogHeader>
        {rows.isError ? (
          <p className="text-sm text-rose-600">{rows.error.message}</p>
        ) : !lesson || !rows.data ? (
          <SkeletonLines />
        ) : (
          <Roll
            key={lesson.id}
            lessonId={lesson.id}
            rows={rows.data}
            started={started}
            onSaved={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Roll({
  lessonId,
  rows,
  started,
  onSaved,
}: {
  lessonId: number;
  rows: Row[];
  started: boolean;
  onSaved: () => void;
}) {
  const [present, setPresent] = useState(
    () => new Set(rows.filter(r => r.present).map(r => r.id))
  );
  const save = trpc.lessons.markAttendance.useMutation({
    onSuccess: () => {
      toast.success("Yoklama yadda saxlanıldı");
      onSaved();
    },
    onError: e => toast.error(e.message),
  });

  if (!rows.length)
    return <p className="text-sm text-slate-400">Bu dərsdə tələbə yoxdur.</p>;

  return (
    <div className="mt-2 grid grid-cols-1 gap-2">
      <p className="text-xs text-slate-500">
        {rows.filter(r => r.coming).length} nəfər gələcəyini bildirib
      </p>
      {rows.map(r => (
        <label
          key={r.id}
          className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 text-sm"
        >
          {started && (
            <input
              type="checkbox"
              checked={present.has(r.id)}
              onChange={e => {
                const next = new Set(present);
                if (e.target.checked) next.add(r.id);
                else next.delete(r.id);
                setPresent(next);
              }}
            />
          )}
          <span className="flex-1 font-semibold">{r.name}</span>
          {r.coming && (
            <span className="text-xs text-emerald-700">gələcək</span>
          )}
        </label>
      ))}
      {started && (
        <button
          className="primary mt-2"
          disabled={save.isPending}
          onClick={() =>
            save.mutate({ id: lessonId, presentIds: Array.from(present) })
          }
        >
          {save.isPending ? "Saxlanılır..." : "Yadda saxla"}
        </button>
      )}
    </div>
  );
}
