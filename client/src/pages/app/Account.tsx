import { useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/_core/hooks/useAuth";
import { Card } from "@/components/Panel";
import SpecialtyChooser from "@/components/SpecialtyChooser";
import { trpc } from "@/lib/trpc";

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
    <div className="grid grid-cols-1 gap-6">
      {(user as { role?: string } | null)?.role === "student" && (
        <Card className="p-6">
          <h3 className="mb-1 font-bold">İxtisaslarım</h3>
          <SpecialtyChooser />
        </Card>
      )}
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
