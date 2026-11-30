import { useState } from "react";
import { Lock } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/_core/hooks/useAuth";
import ConfirmButton from "@/components/ConfirmButton";
import { Card } from "@/components/Panel";
import { trpc } from "@/lib/trpc";

// Tələbə ixtisasa özü qoşulur, amma çıxa bilmir — ixtisası yalnız admin silə bilər.
function MySpecialties() {
  const utils = trpc.useUtils();
  const available = trpc.specialties.available.useQuery();
  const join = trpc.specialties.join.useMutation({
    onSuccess: () => {
      toast.success("İxtisasa qoşuldunuz");
      utils.specialties.available.invalidate();
      utils.auth.me.invalidate();
      utils.dashboard.invalidate();
      utils.tasks.invalidate();
      utils.lessons.invalidate();
      utils.exams.invalidate();
    },
    onError: e => toast.error(e.message),
  });
  const data = available.data;
  if (!data) return null;
  const mine = data.specialties.filter(s => data.mine.includes(s.id));
  const others = data.specialties.filter(s => !data.mine.includes(s.id));
  return (
    <Card className="p-6">
      <h3 className="font-bold">İxtisaslarım</h3>
      <p className="mt-1 text-sm text-slate-500">
        Ən çox {data.max} ixtisas seçə bilərsiniz. Qoşulduqdan sonra ixtisasdan
        çıxmaq olmur — dəyişiklik üçün administratora müraciət edin.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {mine.length ? (
          mine.map(s => (
            <span
              key={s.id}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-3 py-1 text-xs font-semibold text-white"
            >
              <Lock size={12} />
              {s.name}
            </span>
          ))
        ) : (
          <span className="text-sm text-slate-400">Hələ ixtisas seçməmisiniz.</span>
        )}
      </div>
      {data.canJoin && others.length > 0 && (
        <div className="mt-5 grid gap-2">
          {others.map(s => (
            <div
              key={s.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-2.5"
            >
              <span className="text-sm font-medium">{s.name}</span>
              <ConfirmButton
                className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700"
                armedClassName="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-white"
                confirmText="Təsdiqlə — geri çıxmaq olmur"
                pending={join.isPending && join.variables?.specialtyId === s.id}
                pendingText="Qoşulur..."
                onConfirm={() => join.mutate({ specialtyId: s.id })}
              >
                Qoşul
              </ConfirmButton>
            </div>
          ))}
        </div>
      )}
      {!data.canJoin && mine.length >= data.max && (
        <p className="mt-4 text-xs text-slate-400">İxtisas limitinə çatmısınız.</p>
      )}
    </Card>
  );
}

export default function Account() {
  const { user } = useAuth();
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const change = trpc.auth.changePassword.useMutation({
    onSuccess: () => {
      toast.success("Şifrə dəyişdirildi");
      setCur("");
      setNext("");
    },
    onError: e => toast.error(e.message),
  });
  return (
    <div className="grid gap-6">
      {(user as { role?: string } | null)?.role === "student" && <MySpecialties />}
      <Card className="p-6">
        <h3 className="font-bold">Şifrəni dəyiş</h3>
        <div className="mt-4 grid max-w-md gap-3">
          <input
            className="field"
            type="password"
            autoComplete="current-password"
            placeholder="Hazırkı şifrə"
            aria-label="Hazırkı şifrə"
            value={cur}
            onChange={e => setCur(e.target.value)}
          />
          <input
            className="field"
            type="password"
            autoComplete="new-password"
            placeholder="Yeni şifrə (min 10: Aa1@...)"
            aria-label="Yeni şifrə"
            value={next}
            onChange={e => setNext(e.target.value)}
          />
          <button
            className="primary"
            disabled={change.isPending || !cur || !next}
            onClick={() => change.mutate({ current: cur, next })}
          >
            Yadda saxla
          </button>
        </div>
      </Card>
    </div>
  );
}
