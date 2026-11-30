import { TRPCError } from "@trpc/server";
import { getUserSpecialtyIds } from "./db";

// İxtisas bazlı yetki ayrımı: tapşırıq, dərs və imtahan router'ları birlikdə istifadə edir.

export function isStaff(role: string) {
  return role === "admin" || role === "mentor";
}

// undefined = admin (bütün ixtisaslar), [] = ixtisas atanmamış (heçbir şey).
export async function scopeFor(user: { id: number; role: string }): Promise<number[] | undefined> {
  if (user.role === "admin") return undefined;
  return getUserSpecialtyIds(user.id);
}

export async function assertSpecialtyScope(
  user: { id: number; role: string },
  specialtyId: number | null,
  message = "Bu tapşırıq sizin ixtisasınıza aid deyil",
) {
  if (user.role === "admin") return;
  const ids = await getUserSpecialtyIds(user.id);
  if (ids.length === 0 || (specialtyId !== null && !ids.includes(specialtyId))) {
    throw new TRPCError({ code: "FORBIDDEN", message });
  }
}

export const assertTaskScope = (user: { id: number; role: string }, taskSpecialtyId: number | null) =>
  assertSpecialtyScope(user, taskSpecialtyId);

// Yaradılan obyektin ixtisası: admin istədiyini (null = ümumi) seçir, mentor öz ixtisasına bağlanır.
export async function resolveCreateSpecialty(user: { id: number; role: string }, requested: number | null | undefined) {
  if (user.role === "admin") return requested ?? null;
  const ids = await getUserSpecialtyIds(user.id);
  if (ids.length === 0) throw new TRPCError({ code: "FORBIDDEN", message: "Sizə ixtisas təyin edilməyib" });
  return requested && ids.includes(requested) ? requested : ids[0];
}
