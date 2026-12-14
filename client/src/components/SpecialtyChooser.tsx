import { Lock } from "lucide-react";
import { toast } from "sonner";
import ConfirmButton from "@/components/ConfirmButton";
import { trpc } from "@/lib/trpc";

// Tələbə ixtisasa özü qoşulur, amma çıxa bilmir — ixtisası yalnız admin silə bilər.
// Hesab səhifəsində və ixtisassız tələbəyə göstərilən bloklayıcı pəncərədə istifadə olunur.
export default function SpecialtyChooser({
  showMine = true,
}: {
  showMine?: boolean;
}) {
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
    <div>
      <p className="text-sm text-slate-500">
        İstədiyiniz qədər ixtisas seçə bilərsiniz. Qoşulduqdan sonra ixtisasdan
        çıxmaq olmur — dəyişiklik üçün administratora müraciət edin.
      </p>
      {showMine && (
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
            <span className="text-sm text-slate-400">
              Hələ ixtisas seçməmisiniz.
            </span>
          )}
        </div>
      )}
      {data.canJoin && others.length > 0 && (
        <div className="mt-5 grid max-h-[50vh] grid-cols-1 gap-2 overflow-y-auto">
          {others.map(s => (
            <div
              key={s.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-2.5"
            >
              <span className="min-w-0 text-sm font-medium">{s.name}</span>
              <ConfirmButton
                className="shrink-0 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700"
                armedClassName="shrink-0 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-white"
                confirmText="Təsdiqlə (sonra çıxmaq olmur)"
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
      {data.canJoin && others.length === 0 && mine.length > 0 && (
        <p className="mt-4 text-xs text-slate-400">
          Bütün ixtisaslara qoşulmusunuz.
        </p>
      )}
    </div>
  );
}
