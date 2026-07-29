import { useLocation, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { ChevronsUpDown, LayoutGrid, Plus } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useOrg } from "@/hooks/use-org";
import { useSystemFilter } from "@/hooks/use-system-filter";
import { supabase } from "@/lib/supabase-browser";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import { usePageTitleValue } from "@/lib/page-title";
import { QueueHealth } from "@/components/queue-health";
import { openCommandPalette } from "@/lib/command-palette-bus";
import { Search } from "lucide-react";
import type { TaskStatus } from "@/components/status-badge";

type SystemOption = { id: string; name: string; slug: string };

const TASK_STATUSES: TaskStatus[] = [
  "awaiting_approval",
  "pending",
  "in_progress",
  "in_review",
  "completed",
  "failed",
];

type Row = {
  key: string;
  label: string;
  onSelect: () => void;
  leading: React.ReactNode;
  active?: boolean;
};

export function AppTopbar() {
  const t = useT("topbar");
  const navigate = useNavigate();
  const { activeOrg, activeRole } = useOrg();
  const { systemFilter, setSystemFilter } = useSystemFilter();
  const params = useParams({ strict: false }) as { slug?: string } | null;
  const search = useSearch({ strict: false });
  const location = useLocation();
  const showSystemSelector = location.pathname !== "/org";
  // Páginas de escopo de sistema filtradas pelo seletor (sem navegar).
  const FILTERABLE = ["/activity", "/insights", "/deployments"];
  const onFilterablePage = FILTERABLE.some((p) => location.pathname.startsWith(p));
  const slugParam = params?.slug;
  // Sistema exibido no seletor: o da rota /system/$slug, senão o filtro global.
  const activeSlug = slugParam ?? systemFilter ?? undefined;
  const currentTab =
    slugParam && TASK_STATUSES.includes(search.tab as TaskStatus)
      ? (search.tab as TaskStatus)
      : "pending";
  const centerTitle = usePageTitleValue();

  // Ao abrir a página de um sistema, sincroniza o filtro global com o slug da
  // rota, para o seletor refletir e as outras abas herdarem a seleção.
  useEffect(() => {
    if (slugParam && slugParam !== systemFilter) setSystemFilter(slugParam);
  }, [slugParam, systemFilter, setSystemFilter]);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!showSystemSelector) setOpen(false);
  }, [showSystemSelector]);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [highlight, setHighlight] = useState<{ top: number; height: number } | null>(null);

  const { data: systems = [] } = useQuery({
    queryKey: ["systems-selector", activeOrg?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("systems")
        .select("id, name, slug")
        .eq("org_id", activeOrg!.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as SystemOption[];
    },
    enabled: !!activeOrg && showSystemSelector,
  });

  const activeSystem = systems.find((s) => s.slug === activeSlug);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const q = query.trim().toLowerCase();
  const filtered = systems.filter((s) => s.name.toLowerCase().includes(q));
  const rows: Row[] = [
    {
      key: "__all__",
      label: t("allSystems"),
      active: !activeSystem,
      leading: <LayoutGrid className="h-4 w-4 shrink-0 text-muted-foreground" />,
      onSelect: () => {
        setSystemFilter(null);
        // Nas abas filtráveis, só troca o filtro (fica na página). Fora delas,
        // "todos" leva ao dashboard (lista de sistemas).
        if (!onFilterablePage) navigate({ to: "/dashboard" });
        close();
      },
    },
    ...filtered.map((s) => ({
      key: s.id,
      label: s.name,
      active: s.slug === activeSlug,
      leading: (
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-muted text-[10px] font-medium uppercase text-muted-foreground">
          {s.name.slice(0, 1)}
        </span>
      ),
      onSelect: () => {
        setSystemFilter(s.slug);
        // Nas abas filtráveis, só filtra. Fora delas, abre a visão do sistema.
        if (!onFilterablePage) {
          navigate({ to: "/system/$slug", params: { slug: s.slug }, search: { tab: currentTab } });
        }
        close();
      },
    })),
  ];

  // "Criar sistema" fixo no rodapé — sempre presente, mesmo com filtro.
  const allRows: Row[] =
    activeRole === "requester"
      ? rows
      : [
          ...rows,
          {
            key: "__create__",
            label: t("createSystem"),
            leading: <Plus className="h-4 w-4 shrink-0" />,
            onSelect: () => {
              navigate({ to: "/new-system" });
              close();
            },
          },
        ];

  // Reposiciona a barra de destaque no item ativo.
  useLayoutEffect(() => {
    const el = itemRefs.current[activeIndex];
    const container = listRef.current;
    if (!el || !container) {
      setHighlight(null);
      return;
    }
    setHighlight({ top: el.offsetTop, height: el.offsetHeight });
  }, [activeIndex, open, query, allRows.length]);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setQuery("");
      setActiveIndex(0);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, allRows.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      allRows[activeIndex]?.onSelect();
    }
  };

  return (
    <header className="sticky top-0 z-40 flex h-13 items-center gap-2 border-b bg-background/90 px-4 shadow-[0_1px_3px_rgba(0,0,0,0.05)] backdrop-blur dark:shadow-none">
      {centerTitle && (
        <span className="pointer-events-none absolute left-1/2 -translate-x-1/2 text-sm font-medium">
          {centerTitle}
        </span>
      )}
      <Popover open={showSystemSelector && open} onOpenChange={onOpenChange}>
        <PopoverTrigger asChild>
          <Button
            ref={triggerRef}
            variant="ghost"
            size="sm"
            className={cn("max-w-64 gap-1.5 px-2", !showSystemSelector && "hidden")}
          >
            <span className="truncate">{activeSystem?.name ?? t("allSystems")}</span>
            <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={6}
          className="w-72 p-0"
          onKeyDown={onKeyDown}
          onOpenAutoFocus={(e) => {
            // Mantemos o autofoco no input de busca.
            e.preventDefault();
          }}
        >
          {/* Busca */}
          <div className="flex items-center gap-2 border-b px-3 py-2.5">
            <input
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
              placeholder={t("searchPlaceholder")}
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
              Esc
            </kbd>
          </div>

          {/* Lista + barra de destaque deslizante */}
          <div ref={listRef} className="relative max-h-72 overflow-y-auto p-1">
            {highlight && (
              <div
                className="pointer-events-none absolute inset-x-1 rounded-md bg-muted transition-transform duration-150 ease-out"
                style={{
                  height: highlight.height,
                  transform: `translateY(${highlight.top}px)`,
                  top: 0,
                }}
              />
            )}
            {rows.length === 1 && query.trim() !== "" && (
              <div className="px-2.5 py-6 text-center text-sm text-muted-foreground">
                {t("noSystemsFound")}
              </div>
            )}
            {allRows.map((row, i) => {
              const isCreate = row.key === "__create__";
              return (
                <div key={row.key}>
                  {isCreate && <div className="my-1 h-px bg-border" />}
                  <button
                    ref={(el) => {
                      itemRefs.current[i] = el;
                    }}
                    type="button"
                    onMouseMove={() => setActiveIndex(i)}
                    onClick={row.onSelect}
                    className={cn(
                      "relative z-10 flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm outline-none",
                      row.active ? "font-medium text-foreground" : "text-foreground",
                    )}
                  >
                    {row.leading}
                    <span className="truncate">{row.label}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>
      <div className="ml-auto flex items-center gap-2">
        <button
          type="button"
          onClick={openCommandPalette}
          className="flex items-center gap-2 rounded-md border px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Search className="h-3.5 w-3.5" />
          <kbd className="rounded border bg-muted px-1 py-0.5 text-[10px]">⌘K</kbd>
        </button>
        <QueueHealth />
      </div>
    </header>
  );
}
