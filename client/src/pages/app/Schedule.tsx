import { useState } from "react";
import { CalendarDays, CalendarPlus, Check, Plus } from "lucide-react";
import { toast } from "sonner";
import AttendanceDialog, {
  type AttendanceLesson,
} from "@/components/AttendanceDialog";
import ConfirmButton from "@/components/ConfirmButton";
import { Badge, Card } from "@/components/Panel";
import { localInputToIso, splitLessons } from "@/lib/dates";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDateTime, formatTime } from "@/lib/dates";
import { lessonIcs } from "@/lib/ics";
import { trpc } from "@/lib/trpc";
import { DashFallback, useRefreshLists, type PageProps } from "./shared";

const EMPTY_LESSON = {
  title: "",
  instructor: "",
  track: "",
  room: "",
  startsAt: "",
  endsAt: "",
  specialtyId: null as number | null,
};

function downloadIcs(lesson: Parameters<typeof lessonIcs>[0]) {
  const url = URL.createObjectURL(
    new Blob([lessonIcs(lesson)], { type: "text/calendar;charset=utf-8" })
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `ders-${lesson.id}.ics`;
  link.click();
  // Dərhal ləğv etsək, bəzi brauzerlərdə yükləmə başlamadan kəsilir.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export default function Schedule({ isStaff, isAdmin }: PageProps) {
  const dash = trpc.dashboard.useQuery();
  const refreshAll = useRefreshLists();
  const allLessons = trpc.lessons.listAll.useQuery(undefined, {
    enabled: isStaff,
  });
  const specialtyList = trpc.specialties.list.useQuery(undefined, {
    enabled: isAdmin,
  });
  const [lesson, setLesson] = useState(EMPTY_LESSON);
  const [creating, setCreating] = useState(false);
  const createLesson = trpc.lessons.create.useMutation({
    onSuccess: () => {
      toast.success("Dərs əlavə edildi");
      setLesson(EMPTY_LESSON);
      setCreating(false);
      refreshAll();
    },
    onError: e => toast.error(e.message),
  });
  const setLessonStatus = trpc.lessons.setStatus.useMutation({
    onSuccess: () => {
      toast.success("Yeniləndi");
      refreshAll();
    },
    onError: e => toast.error(e.message),
  });
  const removeLesson = trpc.lessons.remove.useMutation({
    onSuccess: () => {
      toast.success("Silindi");
      refreshAll();
    },
    onError: e => toast.error(e.message),
  });

  const [rollLesson, setRollLesson] = useState<AttendanceLesson | null>(null);
  const utils = trpc.useUtils();
  const myAttendance = trpc.lessons.myAttendance.useQuery(undefined, {
    enabled: !isStaff,
  });
  const rsvp = trpc.lessons.rsvp.useMutation({
    onSuccess: () => utils.lessons.myAttendance.invalidate(),
    onError: e => toast.error(e.message),
  });
  const mine = new Map((myAttendance.data ?? []).map(m => [m.lessonId, m]));

  if (!dash.data) return <DashFallback dash={dash} />;
  const data = dash.data;
  const { upcoming, past } = splitLessons(
    (data.lessons ?? []) as {
      id: number;
      title: string;
      track: string;
      instructor: string;
      room: string | null;
      startsAt: Date | string;
      endsAt: Date | string;
    }[]
  );
  return (
    <section>
      {isStaff && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-500">{upcoming.length} aktiv dərs</p>
          <button className="primary" onClick={() => setCreating(true)}>
            <Plus size={16} />
            Yeni dərs
          </button>
        </div>
      )}
      {!upcoming.length && (
        <Card className="p-10 text-center text-sm text-slate-400">
          Qarşıda dərs yoxdur.
        </Card>
      )}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {upcoming.map(l => (
          <Card key={l.id} className="p-6">
            <div className="flex items-start justify-between">
              <Badge tone="blue">{l.track}</Badge>
              <CalendarDays className="text-emerald-600" size={20} />
            </div>
            <h3 className="mt-5 text-lg font-bold">{l.title}</h3>
            <p className="mt-2 text-sm text-slate-500">
              {l.instructor} — {l.room || "Onlayn"}
            </p>
            <div className="mt-5 border-t border-slate-100 pt-4 text-sm font-semibold">
              {formatDateTime(l.startsAt)} → {formatTime(l.endsAt)}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {!isStaff && new Date(l.startsAt).getTime() > Date.now() && (
                <button
                  className={mine.get(l.id)?.coming ? "primary" : "secondary"}
                  aria-pressed={mine.get(l.id)?.coming ?? false}
                  disabled={rsvp.isPending || !myAttendance.data}
                  onClick={() =>
                    rsvp.mutate({
                      id: l.id,
                      coming: !mine.get(l.id)?.coming,
                    })
                  }
                >
                  {mine.get(l.id)?.coming && <Check size={16} />}
                  Gələcəyəm
                </button>
              )}
              <button className="secondary" onClick={() => downloadIcs(l)}>
                <CalendarPlus size={16} />
                Təqvimə əlavə et
              </button>
            </div>
            {isStaff && (
              <div className="mt-2 flex flex-wrap gap-2">
                <button className="secondary" onClick={() => setRollLesson(l)}>
                  Yoklama
                </button>
                <button
                  onClick={() =>
                    setLessonStatus.mutate({ id: l.id, status: "archived" })
                  }
                  className="secondary"
                >
                  Arxivlə
                </button>
                <ConfirmButton
                  onConfirm={() => removeLesson.mutate({ id: l.id })}
                  className="danger"
                  pending={
                    removeLesson.isPending &&
                    removeLesson.variables?.id === l.id
                  }
                >
                  Sil
                </ConfirmButton>
              </div>
            )}
          </Card>
        ))}
      </div>
      {isStaff && (
        <Dialog open={creating} onOpenChange={setCreating}>
          <DialogContent className="max-h-[90vh] overflow-y-auto bg-white sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>Yeni dərs</DialogTitle>
              <DialogDescription>
                Dərs cədvələ əlavə olunur və tələbələrə görünür.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
              <input
                className="field"
                placeholder="Dərsin adı"
                aria-label="Dərsin adı"
                value={lesson.title}
                onChange={e => setLesson({ ...lesson, title: e.target.value })}
              />
              <input
                className="field"
                placeholder="Təlimçi"
                aria-label="Təlimçi"
                maxLength={160}
                value={lesson.instructor}
                onChange={e =>
                  setLesson({ ...lesson, instructor: e.target.value })
                }
              />
              <input
                className="field"
                placeholder="İstiqamət"
                aria-label="İstiqamət"
                maxLength={120}
                value={lesson.track}
                onChange={e => setLesson({ ...lesson, track: e.target.value })}
              />
              <input
                className="field"
                placeholder="Məkan / link"
                aria-label="Məkan / link"
                value={lesson.room}
                onChange={e => setLesson({ ...lesson, room: e.target.value })}
              />
              <label className="text-xs font-semibold text-slate-500">
                Başlama vaxtı
                <input
                  className="field mt-1"
                  type="datetime-local"
                  value={lesson.startsAt}
                  onChange={e =>
                    setLesson({ ...lesson, startsAt: e.target.value })
                  }
                />
              </label>
              <label className="text-xs font-semibold text-slate-500">
                Bitmə vaxtı
                <input
                  className="field mt-1"
                  type="datetime-local"
                  value={lesson.endsAt}
                  onChange={e =>
                    setLesson({ ...lesson, endsAt: e.target.value })
                  }
                />
              </label>
              {isAdmin && (
                <select
                  className="field md:col-span-2"
                  value={lesson.specialtyId ?? ""}
                  onChange={e =>
                    setLesson({
                      ...lesson,
                      specialtyId: e.target.value
                        ? Number(e.target.value)
                        : null,
                    })
                  }
                >
                  <option value="">Hamıya (ümumi dərs)</option>
                  {(specialtyList.data ?? []).map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                className="primary md:col-span-2"
                disabled={createLesson.isPending}
                onClick={() =>
                  createLesson.mutate({
                    ...lesson,
                    startsAt: localInputToIso(lesson.startsAt),
                    endsAt: localInputToIso(lesson.endsAt),
                  })
                }
              >
                <Plus size={16} />
                {createLesson.isPending ? "Yaradılır..." : "Əlavə et"}
              </button>
            </div>
          </DialogContent>
        </Dialog>
      )}
      {past.length > 0 && (
        <Card className="mt-6 p-6">
          <h3 className="font-bold">Keçmiş dərslər ({past.length})</h3>
          <div className="mt-4 space-y-3">
            {past.map(l => (
              <div
                key={l.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4"
              >
                <div>
                  <p className="font-semibold">{l.title}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {formatDateTime(l.startsAt)}, {l.instructor}
                  </p>
                </div>
                {!isStaff && mine.get(l.id)?.present != null && (
                  <Badge tone={mine.get(l.id)?.present ? "green" : "amber"}>
                    {mine.get(l.id)?.present
                      ? "İştirak etmisiniz"
                      : "İştirak etməmisiniz"}
                  </Badge>
                )}
                {isStaff && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      className="secondary bg-white"
                      onClick={() => setRollLesson(l)}
                    >
                      Yoklama
                    </button>
                    <button
                      onClick={() =>
                        setLessonStatus.mutate({ id: l.id, status: "archived" })
                      }
                      className="secondary bg-white"
                    >
                      Arxivlə
                    </button>
                    <ConfirmButton
                      onConfirm={() => removeLesson.mutate({ id: l.id })}
                      className="danger"
                      pending={
                        removeLesson.isPending &&
                        removeLesson.variables?.id === l.id
                      }
                    >
                      Sil
                    </ConfirmButton>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}
      {isStaff && (
        <Card className="mt-6 p-6">
          <h3 className="font-bold">
            Arxivdəki dərslər (
            {
              ((allLessons.data ?? []) as { status: string }[]).filter(
                l => l.status === "archived"
              ).length
            }
            )
          </h3>
          <div className="mt-4 space-y-3">
            {(
              (allLessons.data ?? []) as {
                id: number;
                title: string;
                status: string;
                startsAt: Date | string;
              }[]
            )
              .filter(l => l.status === "archived")
              .map(l => (
                <div
                  key={l.id}
                  className="flex items-center justify-between rounded-xl bg-slate-50 p-4"
                >
                  <p className="font-semibold">{l.title}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      className="secondary bg-white"
                      onClick={() => setRollLesson(l)}
                    >
                      Yoklama
                    </button>
                    <button
                      onClick={() =>
                        setLessonStatus.mutate({ id: l.id, status: "active" })
                      }
                      className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700"
                    >
                      Bərpa et
                    </button>
                    <ConfirmButton
                      onConfirm={() => removeLesson.mutate({ id: l.id })}
                      className="danger"
                      pending={
                        removeLesson.isPending &&
                        removeLesson.variables?.id === l.id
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
      {isStaff && (
        <AttendanceDialog
          lesson={rollLesson}
          onClose={() => setRollLesson(null)}
        />
      )}
    </section>
  );
}
