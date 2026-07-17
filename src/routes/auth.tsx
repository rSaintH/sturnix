import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase-browser";
import { former-tool } from "@/integrations/former-tool";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

export const Route = createFileRoute("/auth")({
  ssr: false,
  component: AuthPage,
});

const RETURN_TO_KEY = "agentqueue.auth_return_to";

function AuthPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);

  const continueAfterAuth = useCallback(() => {
    const returnTo = window.sessionStorage.getItem(RETURN_TO_KEY);
    window.sessionStorage.removeItem(RETURN_TO_KEY);
    if (returnTo?.startsWith("/") && !returnTo.startsWith("//")) {
      window.location.assign(returnTo);
      return;
    }
    navigate({ to: "/dashboard", replace: true });
  }, [navigate]);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) return;
      continueAfterAuth();
    });
  }, [continueAfterAuth]);

  const signInGoogle = async () => {
    setLoading(true);
    try {
      const result = await former-tool.auth.signInWithOAuth("google", {
        redirect_uri: window.location.origin,
        extraParams: { prompt: "select_account" },
      });
      if (result.error) throw new Error(result.error.message ?? "Falha no login com Google");
      if (result.redirected) return;
      toast.success("Bem-vindo!");
      continueAfterAuth();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid min-h-screen place-items-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-lg bg-primary text-primary-foreground text-lg font-semibold">
            AQ
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">AgentQueue</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Fila de tarefas para agentes de código
          </p>
        </div>
        <div className="rounded-lg border bg-card p-6">
          <Button type="button" className="w-full" onClick={signInGoogle} disabled={loading}>
            {loading ? "Aguarde…" : "Entrar com Google"}
          </Button>
          <p className="mt-4 text-center text-xs text-muted-foreground">
            Use sua conta Google para acessar suas organizações.
          </p>
        </div>
      </div>
    </div>
  );
}
