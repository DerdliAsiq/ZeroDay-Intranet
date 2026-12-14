import { useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import ConfirmButton from "@/components/ConfirmButton";
import { Badge, Card, SkeletonLines } from "@/components/Panel";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import type { PageProps } from "./shared";

const EMPTY = {
  title: "",
  url: "",
  description: "",
  specialtyId: null as number | null,
};

export default function Resources({ isStaff, isAdmin }: PageProps) {
  const userId = (useAuth().user as { id?: number } | null)?.id;
  const utils = trpc.useUtils();
  const list = trpc.resources.list.useQuery();
  const specialties = trpc.specialties.available.useQuery();
  const [form, setForm] = useState(EMPTY);

  const refresh = (message: string) => () => {
    toast.success(message);
    utils.resources.list.invalidate();
  };
  const onError = (e: { message: string }) => toast.error(e.message);
  const create = trpc.resources.create.useMutation({
    onSuccess: () => {
      setForm(EMPTY);
      refresh(isStaff ? "Resurs əlavə edildi" : "Təklif göndərildi")();
    },
    onError,
  });
  const approve = trpc.resources.approve.useMutation({
    onSuccess: refresh("Təsdiqləndi"),
    onError,
  });
  const remove = trpc.resources.remove.useMutation({
    onSuccess: refresh("Silindi"),
    onError,
  });

  const names = new Map(
    (specialties.data?.specialties ?? []).map(s => [s.id, s.name])
  );
  // Admin istənilən ixtisası və ya ümumini seçir; tələbə yalnız bir neçə ixtisası varsa.
  const choices = isAdmin
    ? (specialties.data?.specialties ?? [])
    : (specialties.data?.specialties ?? []).filter(s =>
        specialties.data?.mine.includes(s.id)
      );

  return (
    <section className="grid grid-cols-1 gap-5">
      <Card className="p-6">
        <h3 className="font-bold">
          {isStaff ? "Yeni resurs" : "Resurs təklif et"}
        </h3>
        {!isStaff && (
          <p className="mt-1 text-xs text-slate-500">
            Təklifiniz mentor təsdiqindən sonra hamıya görünəcək.
          </p>
        )}
        <form
          className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2"
          onSubmit={e => {
            e.preventDefault();
            create.mutate(form);
          }}
        >
          <input
            className="field"
            placeholder="Başlıq"
            aria-label="Başlıq"
            maxLength={240}
            value={form.title}
            onChange={e => setForm({ ...form, title: e.target.value })}
          />
          <input
            className="field"
            type="url"
            placeholder="https://..."
            aria-label="Link"
            maxLength={2000}
            value={form.url}
            onChange={e => setForm({ ...form, url: e.target.value })}
          />
          <input
            className="field md:col-span-2"
            placeholder="Qısa təsvir (istəyə bağlı)"
            aria-label="Təsvir"
            maxLength={2000}
            value={form.description}
            onChange={e => setForm({ ...form, description: e.target.value })}
          />
          {(isAdmin || (!isStaff && choices.length > 1)) && (
            <select
              className="field"
              aria-label="İxtisas"
              value={form.specialtyId ?? ""}
              onChange={e =>
                setForm({
                  ...form,
                  specialtyId: e.target.value ? Number(e.target.value) : null,
                })
              }
            >
              <option value="">
                {isAdmin ? "Hamıya (ümumi)" : "İxtisas seçin"}
              </option>
              {choices.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          <button
            className="primary"
            disabled={create.isPending || !form.title || !form.url}
          >
            <Plus size={16} />
            {isStaff ? "Əlavə et" : "Təklif et"}
          </button>
        </form>
      </Card>

      {list.isError ? (
        <Card className="p-10 text-center text-sm text-rose-600">
          {list.error.message}
        </Card>
      ) : !list.data ? (
        <SkeletonLines />
      ) : !list.data.length ? (
        <Card className="p-10 text-center text-sm text-slate-400">
          Hələ resurs yoxdur.
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {list.data.map(r => (
            <Card key={r.id} className="p-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="blue">
                  {r.specialtyId === null
                    ? "Ümumi"
                    : (names.get(r.specialtyId) ?? "İxtisas")}
                </Badge>
                {!r.approved && <Badge tone="amber">Təsdiq gözləyir</Badge>}
              </div>
              <a
                href={r.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 block break-words font-bold text-emerald-700 hover:underline"
              >
                {r.title}
              </a>
              <p className="mt-1 break-all text-xs text-slate-400">{r.url}</p>
              {r.description && (
                <p className="mt-2 text-sm text-slate-500">{r.description}</p>
              )}
              <p className="mt-2 text-xs text-slate-400">
                {r.authorName ?? "Naməlum"}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {isStaff && !r.approved && (
                  <button
                    className="secondary"
                    disabled={approve.isPending}
                    onClick={() => approve.mutate({ id: r.id })}
                  >
                    Təsdiqlə
                  </button>
                )}
                {(isStaff || (!r.approved && r.createdBy === userId)) && (
                  <ConfirmButton
                    className="danger"
                    onConfirm={() => remove.mutate({ id: r.id })}
                    pending={remove.isPending && remove.variables?.id === r.id}
                  >
                    Sil
                  </ConfirmButton>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}
