// Postgres unikal indeks pozuntusu (drizzle əsl xətanı "cause"-a qoyur).
export function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } } | null;
  return err?.code === "23505" || err?.cause?.code === "23505";
}
