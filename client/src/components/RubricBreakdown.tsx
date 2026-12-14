export type RubricItem = { label: string; max: number };

// Meyarlar: bal verilibsə "x / max", hələ verilməyibsə maksimum.
export default function RubricBreakdown({
  rubric,
  scores,
}: {
  rubric?: RubricItem[] | null;
  scores?: number[] | null;
}) {
  if (!rubric?.length) return null;
  return (
    <ul className="mt-2 max-w-md space-y-1 text-xs text-slate-500">
      {rubric.map((r, i) => (
        <li key={i} className="flex justify-between gap-4">
          <span>{r.label}</span>
          <span className="shrink-0 font-semibold text-slate-700">
            {scores ? `${scores[i]} / ${r.max}` : `${r.max} bal`}
          </span>
        </li>
      ))}
    </ul>
  );
}
