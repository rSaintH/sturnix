import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Building2, Check, ChevronsUpDown, LogOut, Moon, Plus, Settings, Sun } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase-browser";
import { getStoredTheme, setStoredTheme, type Theme } from "@/lib/theme";
import { toast } from "sonner";
import { useOrg } from "@/hooks/use-org";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function AppHeader() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { orgs, activeOrg, activeRole, setActiveOrg, loading } = useOrg();
  const [theme, setTheme] = useState<Theme>("dark");

  useEffect(() => {
    setTheme(getStoredTheme());
  }, []);

  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setStoredTheme(next);
    setTheme(next);
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    toast.success("Sessão encerrada");
    navigate({ to: "/auth" });
  };

  const navItems = [
    { to: "/dashboard", label: "Sistemas" },
    { to: "/api-keys", label: "Chaves" },
    { to: "/insights", label: "Insights" },
    { to: "/github", label: "GitHub" },
    { to: "/docs", label: "Docs" },
  ] as const;

  return (
    <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur">
      <div className="mx-auto max-w-6xl px-4">
        {/* Linha 1: contexto — org ativa + conta */}
        <div className="flex h-13 items-center gap-2">
          <Link to="/dashboard" className="flex items-center gap-2">
            <img src="/logo-light.png" alt="" className="h-6 w-auto dark:hidden" />
            <img src="/logo-dark.png" alt="" className="hidden h-6 w-auto dark:block" />
            <span className="text-sm font-semibold tracking-tight">Workaegis</span>
          </Link>
          <span className="text-muted-foreground/40">/</span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="max-w-52 gap-1.5 px-2 text-muted-foreground"
                disabled={loading}
              >
                <Building2 className="h-3.5 w-3.5" />
                <span className="truncate text-foreground">
                  {activeOrg?.name ?? "Organização"}
                </span>
                <ChevronsUpDown className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              <DropdownMenuLabel className="text-xs text-muted-foreground">
                Organizações
              </DropdownMenuLabel>
              {orgs.map((org) => (
                <DropdownMenuItem
                  key={org.id}
                  onSelect={() => {
                    setActiveOrg(org.id);
                    void queryClient.invalidateQueries();
                  }}
                >
                  <span className="truncate">{org.name}</span>
                  {org.id === activeOrg?.id && <Check className="ml-auto" />}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => navigate({ to: "/onboarding" })}>
                <Plus /> Criar organização
              </DropdownMenuItem>
              {(activeRole === "admin" || activeRole === "owner") && (
                <DropdownMenuItem onSelect={() => navigate({ to: "/org" })}>
                  <Settings /> Configurações da organização
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="ml-auto flex items-center gap-0.5">
            <Button variant="ghost" size="icon" onClick={toggle} aria-label="Alternar tema">
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Button variant="ghost" size="icon" onClick={signOut} aria-label="Sair">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
        {/* Linha 2: navegação — dentro da org ativa */}
        <nav className="flex items-center gap-1 overflow-x-auto">
          {navItems.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="whitespace-nowrap border-b-2 border-transparent px-2.5 py-2 text-[13px] text-muted-foreground transition-colors hover:text-foreground"
              activeProps={{ className: "border-foreground text-foreground" }}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
