import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { former-tool } from "@/integrations/former-tool";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

export const Route = createFileRoute("/auth")({
  ssr: false,
  component: AuthPage,
});

const ALLOWED_DOMAIN = "giacomoni.com.br";

function AuthPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);

  const enforceDomain = async (email: string | null | undefined) => {
    if (!email || !email.toLowerCase().endsWith(`@${ALLOWED_DOMAIN}`)) {
      await supabase.auth.signOut();
      toast.error(`Acesso restrito a contas @${ALLOWED_DOMAIN}`);
      return false;
    }
    return true;
  };

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) return;
      if (await enforceDomain(data.session.user.email)) {
        navigate({ to: "/dashboard", replace: true });
      }
    });
  }, [navigate]);

  const signInGoogle = async () => {
    setLoading(true);
    try {
      const result = await former-tool.auth.signInWithOAuth("google", {
        redirect_uri: window.location.origin,
        extraParams: { hd: ALLOWED_DOMAIN, prompt: "select_account" },
      });
      if (result.error) throw new Error(result.error.message ?? "Falha no login com Google");
      if (result.redirected) return;
      const { data } = await supabase.auth.getUser();
      if (await enforceDomain(data.user?.email)) {
        toast.success("Bem-vindo!");
        navigate({ to: "/dashboard", replace: true });
      }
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
          <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-xl bg-primary text-primary-foreground text-lg font-semibold">
            AQ
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">AgentQueue</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Fila de tarefas para agentes de código
          </p>
        </div>
        <div className="rounded-xl border bg-card p-6">
          <Button
            type="button"
            className="w-full"
            onClick={signInGoogle}
            disabled={loading}
          >
            {loading ? "Aguarde…" : "Entrar com Google"}
          </Button>
          <p className="mt-4 text-center text-xs text-muted-foreground">
            Acesso restrito a contas <span className="font-medium">@{ALLOWED_DOMAIN}</span>
          </p>
        </div>
      </div>
    </div>
  );
}
