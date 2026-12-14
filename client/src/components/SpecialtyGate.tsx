import { GraduationCap, LogOut } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import SpecialtyChooser from "@/components/SpecialtyChooser";
import { trpc } from "@/lib/trpc";

// İxtisası olmayan tələbə ixtisas seçənə qədər bu pəncərə bağlanmır (Esc, kənara klik, X yoxdur).
// Sistemdə heç bir ixtisas yoxdursa pəncərə açılmır ki, tələbə boş pəncərəyə ilişməsin.
export default function SpecialtyGate({ onLogout }: { onLogout: () => void }) {
  const available = trpc.specialties.available.useQuery();
  const data = available.data;
  const open = !!data && data.mine.length === 0 && data.specialties.length > 0;
  return (
    <Dialog open={open}>
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={e => e.preventDefault()}
        onInteractOutside={e => e.preventDefault()}
        className="max-h-[90dvh] overflow-y-auto bg-white"
      >
        <div className="grid size-11 place-items-center rounded-xl bg-emerald-100 text-emerald-700">
          <GraduationCap size={22} />
        </div>
        <div>
          <DialogTitle className="text-lg font-bold">
            Xoş gəldin! İxtisasınızı seçin
          </DialogTitle>
          <DialogDescription className="mt-1 text-sm text-slate-500">
            Davam etmək üçün ən azı bir ixtisasa qoşulmalısınız. Tasklar,
            dərslər və imtahanlar seçdiyiniz ixtisasa görə göstərilir.
          </DialogDescription>
        </div>
        <SpecialtyChooser showMine={false} />
        <button
          type="button"
          onClick={onLogout}
          className="flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-100"
        >
          <LogOut size={14} />
          Çıxış
        </button>
      </DialogContent>
    </Dialog>
  );
}
