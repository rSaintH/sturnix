import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  BookOpen,
  Building2,
  Check,
  ShieldCheck,
  LayoutGrid,
  Plug,
  Plus,
  Rocket,
} from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { supabase } from "@/lib/supabase-browser";
import { useOrg } from "@/hooks/use-org";
import { useT } from "@/lib/i18n";
import { PALETTE_EVENT } from "@/lib/command-palette-bus";
import { SystemFavicon } from "@/components/system-deployments";

type SystemOption = { id: string; name: string; slug: string };

// Command palette global (Cmd/Ctrl+K): navegação, ações e troca de org/sistema.
export function CommandPalette() {
  const t = useT("palette");
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { orgs, activeOrg, activeRole, setActiveOrg } = useOrg();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(PALETTE_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(PALETTE_EVENT, onOpen);
    };
  }, []);

  const { data: systems = [] } = useQuery({
    queryKey: ["systems-selector", activeOrg?.id],
    enabled: !!activeOrg,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("systems")
        .select("id, name, slug")
        .eq("org_id", activeOrg!.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as SystemOption[];
    },
  });

  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  const navItems = [
    { key: "systems", icon: LayoutGrid, to: "/dashboard" as const },
    { key: "activity", icon: Activity, to: "/activity" as const },
    { key: "insights", icon: BarChart3, to: "/insights" as const },
    { key: "deployments", icon: Rocket, to: "/deployments" as const },
    { key: "security", icon: ShieldCheck, to: "/security" as const },
    { key: "integrations", icon: Plug, to: "/integrations" as const },
    { key: "docs", icon: BookOpen, to: "/docs" as const },
  ].filter(
    (item) => activeRole !== "requester" || item.to === "/dashboard" || item.to === "/security",
  );

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder={t("placeholder")} />
      <CommandList>
        <CommandEmpty>{t("empty")}</CommandEmpty>

        <CommandGroup heading={t("groupActions")}>
          <CommandItem onSelect={() => run(() => navigate({ to: "/new-task" }))}>
            <Plus /> {t("newTask")}
          </CommandItem>
          {activeRole !== "requester" && (
            <CommandItem onSelect={() => run(() => navigate({ to: "/new-system" }))}>
              <Plus /> {t("newSystem")}
            </CommandItem>
          )}
        </CommandGroup>

        <CommandGroup heading={t("groupNav")}>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <CommandItem key={item.key} onSelect={() => run(() => navigate({ to: item.to }))}>
                <Icon /> {t(item.key)}
              </CommandItem>
            );
          })}
        </CommandGroup>

        {systems.length > 0 && (
          <CommandGroup heading={t("groupSystems")}>
            {systems.map((s) => (
              <CommandItem
                key={s.id}
                value={`system ${s.name} ${s.slug}`}
                onSelect={() =>
                  run(() =>
                    navigate({
                      to: "/system/$slug",
                      params: { slug: s.slug },
                      search: { tab: "pending" },
                    }),
                  )
                }
              >
                <SystemFavicon systemId={s.id} name={s.name} className="h-5 w-5 text-[10px]" />
                {s.name}
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {orgs.length > 1 && (
          <>
            <CommandSeparator />
            <CommandGroup heading={t("groupOrgs")}>
              {orgs.map((org) => (
                <CommandItem
                  key={org.id}
                  value={`org ${org.name}`}
                  onSelect={() =>
                    run(() => {
                      setActiveOrg(org.id);
                      void qc.invalidateQueries();
                    })
                  }
                >
                  <Building2 /> {t("switchTo", { name: org.name })}
                  {org.id === activeOrg?.id && <Check className="ml-auto" />}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
      </CommandList>
    </CommandDialog>
  );
}
