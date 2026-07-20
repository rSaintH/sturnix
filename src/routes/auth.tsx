import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase-browser";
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
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) continueAfterAuth();
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      if (session) continueAfterAuth();
    });
    return () => sub.subscription.unsubscribe();
  }, [continueAfterAuth]);

  const signInGoogle = async () => {
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth`,
          queryParams: { prompt: "select_account" },
        },
      });
      if (error) throw new Error(error.message ?? "Falha no login com Google");
      // redireciona para o Google; o retorno recai neste componente
    } catch (err) {
      toast.error((err as Error).message);
      setLoading(false);
    }
  };

  return (
    <div className="grid min-h-screen place-items-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <img src="/logo-light.png" alt="" className="mx-auto mb-3 h-12 w-auto dark:hidden" />
          <img src="/logo-dark.png" alt="" className="mx-auto mb-3 hidden h-12 w-auto dark:block" />
          <h1 className="text-2xl font-semibold tracking-tight">Workaegis</h1>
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
