import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import ConfirmButton from "./ConfirmButton";
import { Card, SkeletonLines } from "./Panel";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";

const ROLE_LABELS: Record<string, string> = {
  admin: "Administrator",
  mentor: "Mentor",
  student: "Tələbə",
};

function PasswordField({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        className="field pr-11"
        type={show ? "text" : "password"}
        placeholder={placeholder}
        autoComplete="new-password"
        value={value}
        onChange={e => onChange(e.target.value)}
      />
      <button
        type="button"
        aria-label={show ? "Şifrəni gizlət" : "Şifrəni göstər"}
        onClick={() => setShow(!show)}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
      >
        {show ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
    </div>
  );
}

function SpecialtyPicker({
  userId,
  role,
  selected,
  specialties,
  disabled,
  onSave,
}: {
  userId: number;
  role: string;
  selected: number[];
  specialties: { id: number; name: string }[];
  disabled?: boolean;
  onSave: (userId: number, ids: number[]) => void;
}) {
  const toggle = (id: number) => {
    if (selected.includes(id))
      onSave(
        userId,
        selected.filter(x => x !== id)
      );
    else onSave(userId, role === "mentor" ? [id] : [...selected, id]);
  };
  if (!specialties.length)
    return <span className="text-xs text-slate-400">İxtisas yoxdur</span>;
  return (
    <div className="flex flex-wrap gap-2">
      {specialties.map(s => (
        <button
          key={s.id}
          type="button"
          disabled={disabled}
          onClick={() => toggle(s.id)}
          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50 ${selected.includes(s.id) ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-500"}`}
        >
          {s.name}
        </button>
      ))}
    </div>
  );
}

export default function AdminUsers() {
  const [userLimit, setUserLimit] = useState(200);
  const [pendingLimit, setPendingLimit] = useState(200);
  const users = trpc.admin.users.useQuery({ limit: userLimit });
  const pending = trpc.admin.pending.useQuery({ limit: pendingLimit });
  const specialtyList = trpc.specialties.list.useQuery();
  const assignments = trpc.specialties.assignments.useQuery();
  const utils = trpc.useUtils();
  const [newSpecialty, setNewSpecialty] = useState("");
  const [renames, setRenames] = useState<Record<number, string>>({});
  const [form, setForm] = useState({
    email: "",
    name: "",
    username: "",
    password: "",
    role: "student" as "admin" | "mentor" | "student",
  });
  const [resetId, setResetId] = useState<number | null>(null);
  const [resetPw, setResetPw] = useState("");
  const [creating, setCreating] = useState(false);

  const create = trpc.admin.createUser.useMutation({
    onSuccess: () => {
      toast.success("İstifadəçi yaradıldı");
      setForm({
        email: "",
        name: "",
        username: "",
        password: "",
        role: "student",
      });
      setCreating(false);
      users.refetch();
    },
    onError: e => toast.error(e.message),
  });
  const approve = trpc.admin.approve.useMutation({
    onSuccess: () => {
      toast.success("Hesab təsdiqləndi");
      pending.refetch();
      users.refetch();
    },
    onError: e => toast.error(e.message),
  });
  const reject = trpc.admin.reject.useMutation({
    onSuccess: () => {
      toast.success("Hesab rədd edildi");
      pending.refetch();
      users.refetch();
    },
    onError: e => toast.error(e.message),
  });
  const reset = trpc.admin.resetPassword.useMutation({
    onSuccess: () => {
      toast.success("Şifrə yeniləndi");
      setResetId(null);
      setResetPw("");
    },
    onError: e => toast.error(e.message),
  });
  const setRole = trpc.admin.setRole.useMutation({
    onSuccess: () => {
      toast.success("Rol yeniləndi");
      users.refetch();
    },
    onError: e => toast.error(e.message),
  });
  const remove = trpc.admin.deleteUser.useMutation({
    onSuccess: () => {
      toast.success("İstifadəçi silindi");
      users.refetch();
      utils.auth.me.invalidate();
    },
    onError: e => toast.error(e.message),
  });
  const refreshSpecialties = () =>
    Promise.all([
      specialtyList.refetch(),
      assignments.refetch(),
      users.refetch(),
    ]);
  const addSpecialty = trpc.specialties.create.useMutation({
    onSuccess: () => {
      toast.success("İxtisas əlavə edildi");
      setNewSpecialty("");
      refreshSpecialties();
    },
    onError: e => toast.error(e.message),
  });
  const renameSpecialty = trpc.specialties.rename.useMutation({
    onSuccess: () => {
      toast.success("Ad yeniləndi");
      refreshSpecialties();
    },
    onError: e => toast.error(e.message),
  });
  const removeSpecialty = trpc.specialties.remove.useMutation({
    onSuccess: () => {
      toast.success("İxtisas silindi");
      refreshSpecialties();
    },
    onError: e => toast.error(e.message),
  });
  const setUserSpecialties = trpc.specialties.setForUser.useMutation({
    onSuccess: async () => {
      toast.success("İxtisaslar yeniləndi");
      utils.auth.me.invalidate();
      // Gözlənilir: siyahı yenilənənə qədər düymələr bağlı qalsın, köhnə seçim göndərilməsin.
      await refreshSpecialties();
    },
    onError: e => toast.error(e.message),
  });

  return (
    <div className="grid grid-cols-1 gap-6">
      <Card className="p-6">
        <h3 className="font-bold">İxtisaslar</h3>
        <div className="mt-4 flex gap-2">
          <input
            className="field"
            placeholder="Yeni ixtisas adı"
            aria-label="Yeni ixtisas adı"
            value={newSpecialty}
            onChange={e => setNewSpecialty(e.target.value)}
          />
          <button
            className="primary !w-auto shrink-0"
            disabled={!newSpecialty.trim() || addSpecialty.isPending}
            onClick={() => addSpecialty.mutate({ name: newSpecialty.trim() })}
          >
            Əlavə et
          </button>
        </div>
        <div className="mt-4 space-y-2">
          {(specialtyList.data ?? []).map(s => (
            <div
              key={s.id}
              className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-2"
            >
              <input
                className="field !w-auto flex-1 !py-1.5 !text-xs"
                value={renames[s.id] ?? s.name}
                onChange={e =>
                  setRenames({ ...renames, [s.id]: e.target.value })
                }
              />
              <button
                className="secondary bg-slate-200"
                onClick={() =>
                  renameSpecialty.mutate({
                    id: s.id,
                    name: renames[s.id] ?? s.name,
                  })
                }
              >
                Saxla
              </button>
              <ConfirmButton
                onConfirm={() => removeSpecialty.mutate({ id: s.id })}
                className="danger"
                armedClassName="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white"
                pending={
                  removeSpecialty.isPending &&
                  removeSpecialty.variables?.id === s.id
                }
              >
                Sil
              </ConfirmButton>
            </div>
          ))}
          {specialtyList.isSuccess && !specialtyList.data?.length && (
            <p className="text-sm text-slate-400">
              Hələ ixtisas yoxdur — yuxarıdan əlavə edin.
            </p>
          )}
        </div>
      </Card>

      <Card className="p-6">
        <h3 className="font-bold">
          Təsdiq gözləyən hesablar ({pending.data?.length ?? 0})
        </h3>
        <div className="mt-4 overflow-x-auto">
          <table className="stack-table w-full text-left text-sm">
            <thead className="border-b border-slate-100 text-xs text-slate-400">
              <tr>
                <th className="pb-3">Ad və soyad</th>
                <th className="pb-3">İstifadəçi adı</th>
                <th className="pb-3">Email</th>
                <th className="pb-3">Seçdiyi ixtisaslar</th>
                <th className="pb-3">Əməliyyat</th>
              </tr>
            </thead>
            <tbody>
              {(
                (pending.data ?? []) as {
                  id: number;
                  name: string | null;
                  username: string | null;
                  email: string | null;
                }[]
              ).map(u => (
                <tr key={u.id} className="border-b border-slate-50">
                  <td className="py-3 font-semibold">{u.name}</td>
                  <td
                    data-label="İstifadəçi adı"
                    className="py-3 text-slate-500"
                  >
                    {u.username || "—"}
                  </td>
                  <td data-label="Email" className="py-3 text-slate-500">
                    {u.email || "—"}
                  </td>
                  <td data-label="Seçdiyi ixtisaslar" className="py-3 pr-3">
                    <SpecialtyPicker
                      userId={u.id}
                      role="student"
                      disabled={setUserSpecialties.isPending}
                      selected={(assignments.data ?? [])
                        .filter(a => a.userId === u.id)
                        .map(a => a.specialtyId)}
                      specialties={
                        (specialtyList.data ?? []) as {
                          id: number;
                          name: string;
                        }[]
                      }
                      onSave={(id, ids) =>
                        setUserSpecialties.mutate({
                          userId: id,
                          specialtyIds: ids,
                        })
                      }
                    />
                  </td>
                  <td className="py-3">
                    <div className="flex gap-2">
                      <button
                        className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-40"
                        disabled={approve.isPending}
                        onClick={() => approve.mutate({ id: u.id })}
                      >
                        Təsdiqlə
                      </button>
                      <button
                        className="danger"
                        disabled={reject.isPending}
                        onClick={() => reject.mutate({ id: u.id })}
                      >
                        Rədd et
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {pending.isPending && <SkeletonLines />}
          {pending.isSuccess && !pending.data?.length && (
            <p className="py-8 text-center text-sm text-slate-400">
              Təsdiq gözləyən hesab yoxdur.
            </p>
          )}
          {(pending.data?.length ?? 0) >= pendingLimit && (
            <button
              className="primary mx-auto mt-4 !py-2 !text-xs"
              onClick={() => setPendingLimit(v => v + 200)}
            >
              Daha çox yüklə
            </button>
          )}
        </div>
      </Card>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="max-h-[90vh] overflow-y-auto bg-white sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Yeni istifadəçi</DialogTitle>
            <DialogDescription>
              Administratorun yaratdığı hesab dərhal təsdiqlənir.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            <input
              className="field"
              placeholder="Ad və soyad"
              aria-label="Ad və soyad"
              value={form.name}
              onChange={e => setForm({ ...form, name: e.target.value })}
            />
            <input
              className="field"
              placeholder="İstifadəçi adı (istəyə bağlı)"
              aria-label="İstifadəçi adı (istəyə bağlı)"
              value={form.username}
              onChange={e => setForm({ ...form, username: e.target.value })}
            />
            <input
              className="field"
              placeholder="Email (istəyə bağlı)"
              aria-label="Email (istəyə bağlı)"
              type="email"
              value={form.email}
              onChange={e => setForm({ ...form, email: e.target.value })}
            />
            <PasswordField
              placeholder="Şifrə (min 10: Aa1!...)"
              value={form.password}
              onChange={v => setForm({ ...form, password: v })}
            />
            <select
              className="field"
              value={form.role}
              onChange={e =>
                setForm({
                  ...form,
                  role: e.target.value as "admin" | "mentor" | "student",
                })
              }
            >
              <option value="student">Tələbə</option>
              <option value="mentor">Mentor</option>
              <option value="admin">Administrator</option>
            </select>
            <button
              className="primary md:col-span-2"
              onClick={() =>
                create.mutate({
                  ...form,
                  email: form.email.trim() || undefined,
                  username: form.username.trim() || undefined,
                })
              }
              disabled={create.isPending}
            >
              {create.isPending ? "Yaradılır..." : "İstifadəçi yarat"}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-bold">
            İstifadəçilər ({users.data?.length ?? 0})
          </h3>
          <button className="primary" onClick={() => setCreating(true)}>
            Yeni istifadəçi
          </button>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="stack-table w-full text-left text-sm">
            <thead className="border-b border-slate-100 text-xs text-slate-400">
              <tr>
                <th className="pb-3">Ad</th>
                <th className="pb-3">İstifadəçi adı</th>
                <th className="pb-3">Email</th>
                <th className="pb-3">Rol</th>
                <th className="pb-3">İxtisaslar</th>
                <th className="pb-3">Əməliyyat</th>
              </tr>
            </thead>
            <tbody>
              {(
                (users.data ?? []) as {
                  id: number;
                  name: string | null;
                  username: string | null;
                  email: string | null;
                  role: string;
                  status: string;
                  specialtyIds: number[];
                }[]
              ).map(u => (
                <tr key={u.id} className="border-b border-slate-50">
                  <td className="py-3 font-semibold">{u.name}</td>
                  <td
                    data-label="İstifadəçi adı"
                    className="py-3 text-slate-500"
                  >
                    {u.username || "—"}
                  </td>
                  <td data-label="Email" className="py-3 text-slate-500">
                    {u.email || "—"}
                  </td>
                  <td data-label="Rol" className="py-3">
                    <select
                      className="field w-32 !py-1.5 !text-xs"
                      value={u.role}
                      onChange={e =>
                        setRole.mutate({
                          id: u.id,
                          role: e.target.value as
                            | "admin"
                            | "mentor"
                            | "student",
                        })
                      }
                    >
                      <option value="student">Tələbə</option>
                      <option value="mentor">Mentor</option>
                      <option value="admin">Administrator</option>
                    </select>
                  </td>
                  <td data-label="İxtisaslar" className="py-3">
                    {u.role === "admin" ? (
                      <span className="text-xs text-slate-400">Hamısı</span>
                    ) : (
                      <SpecialtyPicker
                        userId={u.id}
                        role={u.role}
                        disabled={setUserSpecialties.isPending}
                        selected={u.specialtyIds ?? []}
                        specialties={
                          (specialtyList.data ?? []) as {
                            id: number;
                            name: string;
                          }[]
                        }
                        onSave={(id, ids) =>
                          setUserSpecialties.mutate({
                            userId: id,
                            specialtyIds: ids,
                          })
                        }
                      />
                    )}
                  </td>
                  <td className="py-3">
                    <div className="flex flex-wrap gap-2">
                      <button
                        className="secondary"
                        onClick={() =>
                          setResetId(resetId === u.id ? null : u.id)
                        }
                      >
                        Şifrə
                      </button>
                      <ConfirmButton
                        onConfirm={() => remove.mutate({ id: u.id })}
                        className="danger"
                        armedClassName="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white"
                        pending={
                          remove.isPending && remove.variables?.id === u.id
                        }
                        confirmText="Bəli, silinsin (task və imtahanları sizə keçir)"
                      >
                        Sil
                      </ConfirmButton>
                    </div>
                    {resetId === u.id && (
                      <div className="mt-2 flex gap-2">
                        <div className="flex-1">
                          <PasswordField
                            placeholder="Yeni şifrə (min 10)"
                            value={resetPw}
                            onChange={setResetPw}
                          />
                        </div>
                        <button
                          className="primary !py-1.5 text-xs"
                          onClick={() =>
                            reset.mutate({ id: u.id, password: resetPw })
                          }
                        >
                          Saxla
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {users.isPending && <SkeletonLines />}
          {users.isError && (
            <div className="py-8 text-center">
              <p className="text-sm font-semibold text-red-600">
                Siyahı yüklənmədi
              </p>
              <button
                className="primary mx-auto mt-3 !py-2 text-xs"
                onClick={() => users.refetch()}
              >
                Yenidən cəhd et
              </button>
            </div>
          )}
          {users.isSuccess && !users.data?.length && (
            <p className="py-8 text-center text-sm text-slate-400">
              İstifadəçi yoxdur.
            </p>
          )}
          {(users.data?.length ?? 0) >= userLimit && (
            <button
              className="primary mx-auto mt-4 !py-2 !text-xs"
              onClick={() => setUserLimit(v => v + 200)}
            >
              Daha çox yüklə
            </button>
          )}
        </div>
      </Card>
    </div>
  );
}
