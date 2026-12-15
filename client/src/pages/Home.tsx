import { Suspense, lazy, useEffect, useState } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import {
  LayoutDashboard,
  ClipboardCheck,
  CalendarDays,
  Users,
  LogOut,
  ShieldCheck,
  Menu,
  X,
  KeyRound,
  FileCheck2,
  History,
  Library,
  Moon,
  Sun,
  Search,
  BookOpen,
  ExternalLink,
} from "lucide-react";
import Login from "./Login";
import { PageSkeleton } from "@/components/Panel";
import { useHashRoute } from "@/lib/useHashRoute";
import { useTheme } from "@/contexts/ThemeContext";
import Overview from "./app/Overview";
import Tasks from "./app/Tasks";
import Schedule from "./app/Schedule";
import Account from "./app/Account";
import Resources from "./app/Resources";
import { WIKI_URL, type PageProps, type TabId } from "./app/shared";

// Hər kəsə lazım olmayan hissələr ayrıca yüklənir (tələbə admin/mentor kodunu yükləmir).
const Manage = lazy(() => import("./app/Manage"));
const Audit = lazy(() => import("./app/Audit"));
const AdminUsers = lazy(() => import("@/components/AdminUsers"));
const ExamsStaff = lazy(() => import("@/components/exams/ExamsStaff"));
const ExamsStudent = lazy(() => import("@/components/exams/ExamsStudent"));
const CommandPalette = lazy(() => import("@/components/CommandPalette"));
const SpecialtyGate = lazy(() => import("@/components/SpecialtyGate"));

// URL-dəki ad ↔ tab. Məs. "#/imtahanlar/5".
const SLUGS: Record<TabId, string> = {
  overview: "icmal",
  tasks: "tapsiriqlar",
  schedule: "cedvel",
  exams: "imtahanlar",
  resources: "resurslar",
  manage: "idareetme",
  users: "istifadeciler",
  audit: "jurnal",
  account: "hesab",
};
const BY_SLUG = Object.fromEntries(
  Object.entries(SLUGS).map(([tab, slug]) => [slug, tab as TabId])
);

const nav: { id: TabId; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "overview", label: "İcmal", icon: LayoutDashboard },
  { id: "tasks", label: "Tasklar", icon: ClipboardCheck },
  { id: "schedule", label: "Dərs cədvəli", icon: CalendarDays },
  { id: "exams", label: "İmtahanlar", icon: FileCheck2 },
  { id: "resources", label: "Resurslar", icon: Library },
];

const titles: Record<TabId, string> = {
  overview: "Xoş gəldin",
  tasks: "Tasklar",
  schedule: "Dərs cədvəli",
  exams: "İmtahanlar",
  resources: "Resurslar",
  manage: "Qiymətləndirmə",
  users: "İstifadəçilər",
  audit: "Əməliyyat jurnalı",
  account: "Hesab",
};

function Loading() {
  return <PageSkeleton />;
}

export default function Home() {
  const { user, loading, logout } = useAuth();
  const route = useHashRoute();
  const { theme, toggleTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Ctrl+K / ⌘K hər yerdən axtarışı açır.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(v => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Mobil menyu: Esc ilə bağlansın və açıq olanda arxa fon sürüşməsin.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  const isAdmin = user?.role === "admin";
  const isStaff = user?.role === "admin" || user?.role === "mentor";
  const allowed = (t: TabId | undefined): t is TabId =>
    !!t &&
    (t === "manage"
      ? isStaff
      : t === "users" || t === "audit"
        ? isAdmin
        : true);
  const requested = BY_SLUG[route.slug];
  const tab: TabId = allowed(requested) ? requested : "overview";
  const param = tab === requested ? route.param : null;

  // Tab dəyişəndə səhifənin yuxarısına qayıt.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [tab]);

  if (loading)
    return (
      <div className="grid min-h-screen place-items-center bg-[var(--app-bg)] text-slate-500">
        Yüklənir...
      </div>
    );
  if (!user) return <Login />;

  const navigate: PageProps["navigate"] = (t, p) => route.navigate(SLUGS[t], p);
  const setTab = (t: TabId) => navigate(t);
  const roleLabel =
    user.role === "admin"
      ? "Administrator"
      : user.role === "mentor"
        ? "Mentor"
        : "Tələbə";
  const pageProps: PageProps = { isStaff, isAdmin, navigate };
  const examParam = param && /^\d+$/.test(param) ? Number(param) : null;
  const openExam = (id: number | null) => navigate("exams", id);

  return (
    <div className="min-h-screen bg-[var(--app-bg)] text-slate-900">
      {open && (
        <div
          className="theme-fixed fixed inset-0 z-30 bg-slate-950/50 backdrop-blur-sm lg:hidden"
          onClick={() => setOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside
        id="main-menu"
        aria-label="Əsas menyu"
        className={`theme-fixed fixed inset-y-0 left-0 z-40 flex w-72 max-w-[85vw] flex-col overflow-y-auto overscroll-contain border-r border-slate-200 bg-slate-950 px-5 py-6 text-white transition-transform lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-xl bg-emerald-400 text-slate-950">
              <ShieldCheck size={21} />
            </div>
            <div>
              <b className="block tracking-wide">ZERO DAY</b>
              <span className="text-xs text-slate-400">İntranet</span>
            </div>
          </div>
          <button
            className="lg:hidden"
            onClick={() => setOpen(false)}
            aria-label="Menyunu bağla"
          >
            <X />
          </button>
        </div>
        <div className="mt-8 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 lg:mt-12">
          <p className="font-semibold">{user.name || "Zero Day üzvü"}</p>
          <p className="mt-1 truncate text-xs text-slate-400">{user.email}</p>
        </div>
        <nav className="mt-6 space-y-1.5 lg:mt-8 lg:space-y-2">
          {nav.map(n => (
            <button
              key={n.id}
              aria-current={tab === n.id ? "page" : undefined}
              onClick={() => {
                setTab(n.id);
                setOpen(false);
              }}
              className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm transition ${tab === n.id ? "bg-emerald-400 font-semibold text-slate-950" : "text-slate-400 hover:bg-slate-900 hover:text-white"}`}
            >
              <n.icon size={18} />
              {n.label}
            </button>
          ))}
          <a
            href={WIKI_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm text-slate-400 transition hover:bg-slate-900 hover:text-white"
          >
            <BookOpen size={18} />
            Wiki
            <ExternalLink size={14} className="ml-auto" aria-hidden="true" />
            <span className="sr-only">(yeni sekmədə açılır)</span>
          </a>
          {isStaff && (
            <button
              aria-current={tab === "manage" ? "page" : undefined}
              onClick={() => {
                setTab("manage");
                setOpen(false);
              }}
              className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm transition ${tab === "manage" ? "bg-emerald-400 font-semibold text-slate-950" : "text-slate-400 hover:bg-slate-900 hover:text-white"}`}
            >
              <Users size={18} />
              Qiymətləndirmə
            </button>
          )}
          {isAdmin && (
            <button
              aria-current={tab === "users" ? "page" : undefined}
              onClick={() => {
                setTab("users");
                setOpen(false);
              }}
              className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm transition ${tab === "users" ? "bg-emerald-400 font-semibold text-slate-950" : "text-slate-400 hover:bg-slate-900 hover:text-white"}`}
            >
              <Users size={18} />
              İstifadəçilər
            </button>
          )}
          {isAdmin && (
            <button
              aria-current={tab === "audit" ? "page" : undefined}
              onClick={() => {
                setTab("audit");
                setOpen(false);
              }}
              className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm transition ${tab === "audit" ? "bg-emerald-400 font-semibold text-slate-950" : "text-slate-400 hover:bg-slate-900 hover:text-white"}`}
            >
              <History size={18} />
              Jurnal
            </button>
          )}
          <button
            aria-current={tab === "account" ? "page" : undefined}
            onClick={() => {
              setTab("account");
              setOpen(false);
            }}
            className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm transition ${tab === "account" ? "bg-emerald-400 font-semibold text-slate-950" : "text-slate-400 hover:bg-slate-900 hover:text-white"}`}
          >
            <KeyRound size={18} />
            Hesab
          </button>
        </nav>
        <div className="mt-auto pt-6">
          <button
            onClick={() => logout()}
            className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm text-slate-400 hover:bg-slate-900 hover:text-white"
          >
            <LogOut size={17} />
            Çıxış
          </button>
        </div>
      </aside>

      <div className="lg:pl-72">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/85 px-4 backdrop-blur sm:px-5 md:h-20 md:px-10">
          <button
            className="-ml-1 grid size-10 shrink-0 place-items-center rounded-lg hover:bg-slate-100 lg:hidden"
            onClick={() => setOpen(true)}
            aria-label="Menyunu aç"
            aria-expanded={open}
            aria-controls="main-menu"
          >
            <Menu size={22} />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-bold md:text-xl">
              {titles[tab] ?? tab}
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Axtar (Ctrl+K)"
              className="flex size-10 items-center justify-center gap-2 rounded-full border border-slate-200 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-900 md:size-auto md:px-3 md:py-2"
            >
              <Search size={16} />
              <span className="hidden md:inline">Axtar</span>
              <kbd className="hidden rounded bg-slate-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-slate-500 md:inline">
                Ctrl K
              </kbd>
            </button>
            {toggleTheme && (
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={
                  theme === "dark" ? "İşıqlı rejimə keç" : "Qaranlıq rejimə keç"
                }
                title={theme === "dark" ? "İşıqlı rejim" : "Qaranlıq rejim"}
                className="grid size-10 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
              </button>
            )}
            <span className="hidden text-sm text-slate-500 sm:block">
              {roleLabel}
            </span>
            <div className="hidden size-10 place-items-center rounded-full bg-emerald-100 font-bold text-emerald-700 sm:grid">
              {(user.name || "Z")[0]}
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-5 md:space-y-8 md:p-10">
          <Suspense fallback={<Loading />}>
            {tab === "overview" && <Overview {...pageProps} />}
            {tab === "tasks" && <Tasks {...pageProps} />}
            {tab === "schedule" && <Schedule {...pageProps} />}
            {tab === "resources" && <Resources {...pageProps} />}
            {tab === "manage" && isStaff && <Manage />}
            {tab === "exams" &&
              (isStaff ? (
                <ExamsStaff
                  isAdmin={isAdmin}
                  selectedId={examParam}
                  onSelect={openExam}
                />
              ) : (
                <ExamsStudent activeExamId={examParam} onOpen={openExam} />
              ))}
            {tab === "users" && isAdmin && <AdminUsers />}
            {tab === "audit" && isAdmin && <Audit />}
            {tab === "account" && <Account />}
          </Suspense>
        </main>
        {user.role === "student" && (
          <Suspense fallback={null}>
            <SpecialtyGate onLogout={() => logout()} />
          </Suspense>
        )}
        {paletteOpen && (
          <Suspense fallback={null}>
            <CommandPalette
              open={paletteOpen}
              onOpenChange={setPaletteOpen}
              {...pageProps}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
}
