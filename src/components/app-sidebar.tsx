import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  BookOpen,
  Building2,
  Check,
  ChevronsUpDown,
  KeyRound,
  Languages,
  LayoutGrid,
  LogOut,
  Moon,
  Plug,
  Plus,
  Rocket,
  Settings,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase-browser";
import { getSigningKeyInfo } from "@/lib/signing";
import { cn } from "@/lib/utils";
import { applyTheme, getStoredTheme, setStoredTheme, THEME_KEY, type Theme } from "@/lib/theme";
import { toast } from "sonner";
import { useOrg } from "@/hooks/use-org";
import { useT, useLocale } from "@/lib/i18n";
import { SystemFavicon } from "@/components/system-deployments";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Grupo de escopo de SISTEMA (filtrado pelo seletor da topbar).
const systemNav = [
  { to: "/activity", labelKey: "activity", icon: Activity },
  { to: "/insights", labelKey: "insights", icon: BarChart3 },
  { to: "/deployments", labelKey: "deployments", icon: Rocket },
] as const;

// Grupo de conta/organização (não é escopo de sistema).
const accountNav = [
  { to: "/security", labelKey: "security", icon: ShieldCheck },
  { to: "/integrations", labelKey: "integrations", icon: Plug },
  { to: "/docs", labelKey: "docs", icon: BookOpen },
] as const;

export function AppSidebar() {
  const t = useT("sidebar");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { orgs, activeOrg, activeRole, setActiveOrg, loading } = useOrg();
  const params = useParams({ strict: false }) as { slug?: string } | null;
  const activeSlug = params?.slug;
  // Sistema ativo (pelo slug da rota) só para exibir o favicon no link "overview".
  const { data: activeSystem } = useQuery({
    queryKey: ["sidebar-active-system", activeOrg?.id, activeSlug],
    enabled: !!activeOrg?.id && !!activeSlug,
    queryFn: async () => {
      const { data } = await supabase
        .from("systems")
        .select("id, name")
        .eq("org_id", activeOrg!.id)
        .eq("slug", activeSlug!)
        .maybeSingle();
      return data;
    },
  });
  const { locale, setLocale } = useLocale();
  const [theme, setTheme] = useState<Theme>(() => getStoredTheme());

  useEffect(() => {
    const syncTheme = (event: StorageEvent) => {
      if (event.key !== null && event.key !== THEME_KEY) return;
      const stored = getStoredTheme();
      applyTheme(stored);
      setTheme(stored);
    };
    window.addEventListener("storage", syncTheme);
    return () => window.removeEventListener("storage", syncTheme);
  }, []);

  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setStoredTheme(next);
    setTheme(next);
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    toast.success(t("sessionEnded"));
    navigate({ to: "/auth" });
  };

  return (
    <aside className="sticky top-0 flex h-[calc(100vh-0.25rem)] w-60 shrink-0 flex-col border-r bg-background shadow-[inset_-11px_0_14px_-14px_rgba(0,0,0,0.18)] dark:shadow-none">
      {/* Topo: seletor de organização */}
      <div className="flex h-13 items-center border-b px-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start gap-1.5 px-2 text-muted-foreground"
              disabled={loading}
            >
              <Building2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate text-foreground">
                {activeOrg?.name ?? t("orgFallback")}
              </span>
              <ChevronsUpDown className="ml-auto h-3.5 w-3.5 shrink-0" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              {t("organizations")}
            </DropdownMenuLabel>
            {orgs.map((org) => (
              <DropdownMenuItem
                key={org.id}
                onSelect={() => {
                  setActiveOrg(org.id);
                  void queryClient.invalidateQueries();
                }}
              >
                <div className="flex min-w-0 flex-col">
                  <span className="truncate">{org.name}</span>
                  <span className="truncate text-xs text-muted-foreground">{org.slug}</span>
                </div>
                {org.id === activeOrg?.id && <Check className="ml-auto shrink-0" />}
              </DropdownMenuItem>
            ))}
            {activeRole !== "requester" && <DropdownMenuSeparator />}
            {activeRole !== "requester" && (
              <DropdownMenuItem onSelect={() => navigate({ to: "/onboarding" })}>
                <Plus /> {t("createOrg")}
              </DropdownMenuItem>
            )}
            {(activeRole === "admin" || activeRole === "owner") && (
              <DropdownMenuItem onSelect={() => navigate({ to: "/org" })}>
                <Settings /> {t("orgSettings")}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Navegação */}
      <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-2">
        {activeSlug ? (
          <Link
            to="/system/$slug"
            params={{ slug: activeSlug }}
            search={{ tab: "pending" }}
            className="flex items-center gap-2.5 rounded-md bg-muted px-2.5 py-2 text-[13px] text-foreground transition-colors"
          >
            {activeSystem ? (
              <SystemFavicon
                systemId={activeSystem.id}
                name={activeSystem.name}
                className="h-4 w-4 shrink-0 text-[9px]"
              />
            ) : (
              <LayoutGrid className="h-4 w-4 shrink-0" />
            )}
            {t("overview")}
          </Link>
        ) : (
          <Link
            to="/dashboard"
            className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            activeProps={{ className: "bg-muted text-foreground" }}
          >
            <LayoutGrid className="h-4 w-4 shrink-0" />
            {activeRole === "requester" ? t("overview") : t("systems")}
          </Link>
        )}
        {activeRole !== "requester" &&
          systemNav.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                activeProps={{ className: "bg-muted text-foreground" }}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {t(item.labelKey)}
              </Link>
            );
          })}

        {/* Divisória: acima é escopo de sistema; abaixo é conta/organização. */}
        <div className="mx-2.5 my-1.5 h-px bg-border" />

        {accountNav
          .filter((item) => activeRole !== "requester" || item.to === "/security")
          .map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                activeProps={{ className: "bg-muted text-foreground" }}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {t(item.labelKey)}
              </Link>
            );
          })}
      </nav>

      {/* Rodapé: conta */}
      <div className="flex items-center gap-0.5 border-t p-2">
        <Button variant="ghost" size="icon" onClick={toggle} aria-label={t("toggleTheme")}>
          {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setLocale(locale === "pt" ? "en" : "pt")}
          aria-label={t("language")}
          className="gap-1.5 px-2 text-muted-foreground"
        >
          <Languages className="h-4 w-4" />
          <span className="text-xs font-medium uppercase">{locale}</span>
        </Button>
        {activeRole !== "requester" && <SigningKeyIndicator />}
        <Button
          variant="ghost"
          size="icon"
          onClick={signOut}
          aria-label={t("signOut")}
          className={activeRole === "requester" ? "ml-auto" : undefined}
        >
          <LogOut className="h-4 w-4" />
        </Button>
      </div>
    </aside>
  );
}

// Indicador do rodapé: verde se a chave deste dispositivo está registrada e
// usável (não revogada/comprometida) na conta; vermelho caso contrário.
function SigningKeyIndicator() {
  const t = useT("sidebar");
  const { data: ok, isLoading } = useQuery({
    queryKey: ["device-key-registered"],
    queryFn: async () => {
      const info = await getSigningKeyInfo();
      const { data } = await supabase
        .from("user_signing_keys")
        .select("key_id")
        .eq("key_id", info.keyId)
        .is("revoked_at", null)
        .is("compromised_at", null)
        .maybeSingle();
      return !!data;
    },
  });

  return (
    <Link
      to="/security"
      aria-label={ok ? t("signingActive") : t("signingInactive")}
      title={ok ? t("signingActive") : t("signingInactive")}
      className="ml-auto grid h-9 w-9 place-items-center rounded-md text-muted-foreground hover:bg-muted"
    >
      <span className="relative">
        <KeyRound className="h-4 w-4" />
        <span
          className={cn(
            "absolute -right-1 -top-1 h-2 w-2 rounded-full ring-2 ring-background",
            isLoading ? "bg-muted-foreground/40" : ok ? "bg-status-completed" : "bg-destructive",
          )}
        />
      </span>
    </Link>
  );
}
