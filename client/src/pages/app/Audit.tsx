import { useState } from "react";
import { Card, SkeletonLines } from "@/components/Panel";
import { formatDateTime } from "@/lib/dates";
import { trpc } from "@/lib/trpc";

const ACTIONS: Record<string, string> = {
  "admin.approve": "Hesabı təsdiqlədi",
  "admin.reject": "Hesabı rədd etdi",
  "admin.createUser": "İstifadəçi yaratdı",
  "admin.resetPassword": "Şifrəni sıfırladı",
  "admin.deleteUser": "İstifadəçini sildi",
  "admin.setRole": "Rolu dəyişdi",
  "specialties.create": "İxtisas yaratdı",
  "specialties.rename": "İxtisasın adını dəyişdi",
  "specialties.remove": "İxtisası sildi",
  "specialties.setForUser": "İstifadəçinin ixtisasını dəyişdi",
  "tasks.create": "Task yaratdı",
  "tasks.setStatus": "Taskın vəziyyətini dəyişdi",
  "tasks.remove": "Taskı sildi",
  "submissions.review": "Qiymət verdi",
  "lessons.create": "Dərs yaratdı",
  "lessons.setStatus": "Dərsin vəziyyətini dəyişdi",
  "lessons.remove": "Dərsi sildi",
  "lessons.markAttendance": "Yoklama apardı",
  "exams.create": "İmtahan yaratdı",
  "exams.update": "İmtahanı dəyişdi",
  "exams.setAccessCode": "İmtahan şifrəsini dəyişdi",
  "exams.setStatus": "İmtahanın vəziyyətini dəyişdi",
  "exams.setResultsVisible": "Nəticələri elan etdi",
  "exams.replaceQuestions": "İmtahan suallarını dəyişdi",
  "exams.remove": "İmtahanı sildi",
  "resources.create": "Resurs əlavə etdi",
  "resources.approve": "Resursu təsdiqlədi",
  "resources.remove": "Resursu sildi",
  "badges.create": "Rozet çeşidi yaratdı",
  "badges.remove": "Rozet çeşidini sildi",
  "badges.setImage": "Rozet görselini dəyişdi",
  "badges.award": "Rozet verdi",
  "badges.revoke": "Rozeti geri aldı",
  "auth.changePassword": "Öz şifrəsini dəyişdi",
};

const FIELDS: Record<string, string> = {
  role: "rol",
  status: "vəziyyət",
  grade: "qiymət",
  scores: "ballar",
  name: "ad",
  title: "başlıq",
};

function describe(detail: Record<string, unknown>) {
  return Object.entries(FIELDS)
    .filter(([key]) => detail[key] !== undefined)
    .map(([key, label]) => `${label}: ${String(detail[key])}`)
    .join(", ");
}

export default function Audit() {
  const [limit, setLimit] = useState(100);
  const log = trpc.audit.list.useQuery({ limit });

  if (log.isError)
    return (
      <Card className="p-10 text-center text-sm text-rose-600">
        {log.error.message}
      </Card>
    );
  if (!log.data) return <SkeletonLines />;

  return (
    <Card className="p-6">
      <p className="text-xs text-slate-500">
        Admin və mentorların etdiyi dəyişikliklər. Qeydlər saytdan silinmir.
      </p>
      {!log.data.length ? (
        <p className="py-8 text-center text-sm text-slate-400">
          Hələ qeyd yoxdur.
        </p>
      ) : (
        <ul className="mt-4 space-y-2 text-sm">
          {log.data.map(entry => (
            <li key={entry.id} className="rounded-xl bg-slate-50 p-3">
              <p>
                <b>{entry.actorName}</b> —{" "}
                {ACTIONS[entry.action] ?? entry.action}
                {entry.target ? `: ${entry.target}` : ""}
              </p>
              <p className="mt-1 break-words text-xs text-slate-500">
                {[
                  formatDateTime(entry.createdAt),
                  describe(entry.detail),
                  entry.ip,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </li>
          ))}
        </ul>
      )}
      {log.data.length >= limit && limit < 10_000 && (
        <button
          className="secondary mx-auto mt-4"
          onClick={() => setLimit(v => v + 100)}
        >
          Daha çox yüklə
        </button>
      )}
    </Card>
  );
}
