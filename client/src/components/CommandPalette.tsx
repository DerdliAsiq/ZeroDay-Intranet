import {
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  FileCheck2,
  KeyRound,
  Library,
  LayoutDashboard,
  Moon,
  Sun,
  Users,
} from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";
import { useTheme } from "@/contexts/ThemeContext";
import { trpc } from "@/lib/trpc";
import { WIKI_URL, type PageProps, type TabId } from "@/pages/app/shared";

// Ctrl+K / ⌘K: səhifələrə, tapşırıqlara, imtahanlara və dərslərə klaviatura ilə sürətli keçid.
export default function CommandPalette({
  open,
  onOpenChange,
  isStaff,
  isAdmin,
  navigate,
}: PageProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { theme, toggleTheme } = useTheme();
  // Məlumat yalnız palitra açılanda soruşulur (çox vaxt artıq keşdə olur).
  const dash = trpc.dashboard.useQuery(undefined, { enabled: open });
  const exams = trpc.exams.list.useQuery(undefined, { enabled: open });

  const go = (tab: TabId, param?: number | null) => {
    onOpenChange(false);
    navigate(tab, param);
  };

  const pages: {
    tab: TabId;
    label: string;
    icon: typeof LayoutDashboard;
    keywords: string;
  }[] = [
    {
      tab: "overview",
      label: "İcmal",
      icon: LayoutDashboard,
      keywords: "ana səhifə dashboard",
    },
    {
      tab: "tasks",
      label: "Tasklar",
      icon: ClipboardCheck,
      keywords: "task təhvil",
    },
    {
      tab: "schedule",
      label: "Dərs cədvəli",
      icon: CalendarDays,
      keywords: "dərs sessiya cədvəl",
    },
    {
      tab: "exams",
      label: "İmtahanlar",
      icon: FileCheck2,
      keywords: "imtahan test",
    },
    {
      tab: "resources",
      label: "Resurslar",
      icon: Library,
      keywords: "resurs link material kitabxana",
    },
    ...(isStaff
      ? [
          {
            tab: "manage" as TabId,
            label: "Qiymətləndirmə — təhvillər",
            icon: Users,
            keywords: "qiymət təhvil",
          },
        ]
      : []),
    ...(isAdmin
      ? [
          {
            tab: "users" as TabId,
            label: "İstifadəçilər",
            icon: Users,
            keywords: "istifadəçi ixtisas onay",
          },
          {
            tab: "audit" as TabId,
            label: "Əməliyyat jurnalı",
            icon: Users,
            keywords: "jurnal tarixçə kim nə",
          },
        ]
      : []),
    {
      tab: "account",
      label: "Hesab — şifrəni dəyiş",
      icon: KeyRound,
      keywords: "şifrə parol hesab",
    },
  ];
  const tasks = (dash.data?.tasks ?? []) as { id: number; title: string }[];
  const lessons = (dash.data?.lessons ?? []) as { id: number; title: string }[];
  const examRows: { id: number; title: string; target: number | null }[] =
    exams.data?.role === "staff"
      ? exams.data.exams.map(e => ({ id: e.id, title: e.title, target: e.id }))
      : exams.data?.role === "student"
        ? exams.data.exams.map(e => ({
            id: e.id,
            title: e.title,
            target: e.attempt?.status === "in_progress" ? e.id : null,
          }))
        : [];

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Axtarış"
      description="Səhifə, task, imtahan və ya dərs axtarın"
      className="bg-white sm:max-w-lg"
    >
      <CommandInput placeholder="Axtar: səhifə, task, imtahan..." />
      <CommandList>
        <CommandEmpty>Heç nə tapılmadı.</CommandEmpty>
        <CommandGroup heading="Səhifələr">
          {pages.map(p => (
            <CommandItem
              key={p.tab}
              value={`${p.label} ${p.keywords}`}
              onSelect={() => go(p.tab)}
            >
              <p.icon />
              {p.label}
            </CommandItem>
          ))}
          <CommandItem
            value="Wiki bilik bazası"
            onSelect={() => {
              window.open(WIKI_URL, "_blank", "noopener,noreferrer");
              onOpenChange(false);
            }}
          >
            <BookOpen />
            Wiki
            <CommandShortcut>Yeni sekmə</CommandShortcut>
          </CommandItem>
        </CommandGroup>
        {examRows.length > 0 && (
          <CommandGroup heading="İmtahanlar">
            {examRows.map(e => (
              <CommandItem
                key={`exam-${e.id}`}
                value={`imtahan ${e.title} #${e.id}`}
                onSelect={() => go("exams", e.target)}
              >
                <FileCheck2 />
                {e.title}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {tasks.length > 0 && (
          <CommandGroup heading="Tasklar">
            {tasks.map(t => (
              <CommandItem
                key={`task-${t.id}`}
                value={`task ${t.title} #${t.id}`}
                onSelect={() => go("tasks")}
              >
                <ClipboardCheck />
                {t.title}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {lessons.length > 0 && (
          <CommandGroup heading="Dərslər">
            {lessons.map(l => (
              <CommandItem
                key={`lesson-${l.id}`}
                value={`dərs ${l.title} #${l.id}`}
                onSelect={() => go("schedule")}
              >
                <CalendarDays />
                {l.title}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {toggleTheme && (
          <CommandGroup heading="Görünüş">
            <CommandItem
              value="tema qaranlıq açıq rejim dark light"
              onSelect={() => {
                toggleTheme();
                onOpenChange(false);
              }}
            >
              {theme === "dark" ? <Sun /> : <Moon />}
              {theme === "dark" ? "İşıqlı rejimə keç" : "Qaranlıq rejimə keç"}
              <CommandShortcut>Tema</CommandShortcut>
            </CommandItem>
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
