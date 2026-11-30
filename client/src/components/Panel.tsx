export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-slate-200 bg-white shadow-[0_8px_30px_rgba(15,23,42,.05)] ${className}`}>{children}</div>;
}

export function Badge({ children, tone = "green" }: { children: React.ReactNode; tone?: "green" | "amber" | "blue" | "red" | "slate" }) {
  const cls = {
    green: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    blue: "bg-blue-50 text-blue-700",
    red: "bg-rose-50 text-rose-700",
    slate: "bg-slate-100 text-slate-600",
  }[tone];
  return <span className={`inline-block shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${cls}`}>{children}</span>;
}

// Yüklənmə skeletləri: məzmunun təxmini formasını göstərir, "Yüklənir..." yazısından az sıçrayır.
function Bar({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-slate-100 ${className}`} />;
}

export function SkeletonLines({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3 py-4" role="status" aria-label="Yüklənir">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-xl bg-slate-50 p-4">
          <div className="flex-1 space-y-2"><Bar className="h-4 w-1/3" /><Bar className="h-3 w-1/2" /></div>
          <Bar className="h-6 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function PageSkeleton({ cards = 3 }: { cards?: number }) {
  return (
    <div className="space-y-4" role="status" aria-label="Yüklənir">
      {Array.from({ length: cards }, (_, i) => (
        <Card key={i} className="space-y-3 p-6">
          <Bar className="h-5 w-1/4" />
          <Bar className="h-4 w-2/3" />
          <Bar className="h-4 w-1/2" />
        </Card>
      ))}
    </div>
  );
}
