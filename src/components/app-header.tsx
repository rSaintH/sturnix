import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Moon, Sun, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase-browser";
import { getStoredTheme, setStoredTheme, type Theme } from "@/lib/theme";
import { toast } from "sonner";

export function AppHeader() {
  const navigate = useNavigate();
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
      <div className="mx-auto flex h-13 max-w-6xl items-center gap-6 px-4">
        <Link to="/dashboard" className="flex items-center gap-2">
          <span className="grid h-6 w-6 place-items-center rounded bg-foreground text-[11px] font-bold text-background">
            AQ
          </span>
          <span className="text-sm font-semibold tracking-tight">AgentQueue</span>
        </Link>
        <nav className="hidden items-center gap-0.5 md:flex">
          {navItems.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="rounded-md px-2.5 py-1.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground"
              activeProps={{ className: "bg-accent text-foreground" }}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-0.5">
          <Button variant="ghost" size="icon" onClick={toggle} aria-label="Alternar tema">
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
          <Button variant="ghost" size="icon" onClick={signOut} aria-label="Sair">
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </header>
  );
}
