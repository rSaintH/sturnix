import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { former-tool } from "@/integrations/former-tool";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { toast } from "sonner";

export const Route = createFileRoute("/auth")({
  ssr: false,
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<"signin" | "signup">("signin");

  const ALLOWED_DOMAIN = "giacomoni.com.br";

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

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.toLowerCase().endsWith(`@${ALLOWED_DOMAIN}`)) {
      toast.error(`Use um email @${ALLOWED_DOMAIN}`);
      return;
    }
    setLoading(true);
    try {
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        toast.success("Bem-vindo!");
        navigate({ to: "/dashboard", replace: true });
      } else {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        toast.success("Conta criada! Verifique seu email se necessário.");
        navigate({ to: "/dashboard", replace: true });
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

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
          <Tabs value={mode} onValueChange={(v) => setMode(v as "signin" | "signup")}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="signin">Entrar</TabsTrigger>
              <TabsTrigger value="signup">Criar conta</TabsTrigger>
            </TabsList>
            <TabsContent value={mode} className="mt-4">
              <form onSubmit={submit} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="password">Senha</Label>
                  <Input
                    id="password"
                    type="password"
                    autoComplete={mode === "signin" ? "current-password" : "new-password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={6}
                    required
                  />
                </div>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? "Aguarde…" : mode === "signin" ? "Entrar" : "Criar conta"}
                </Button>
              </form>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? "Aguarde…" : mode === "signin" ? "Entrar" : "Criar conta"}
                </Button>
              </form>
              <div className="my-4 flex items-center gap-2 text-xs text-muted-foreground">
                <div className="h-px flex-1 bg-border" />
                ou
                <div className="h-px flex-1 bg-border" />
              </div>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={signInGoogle}
                disabled={loading}
              >
                Entrar com Google
              </Button>
              <p className="mt-4 text-center text-xs text-muted-foreground">
                Acesso restrito a contas <span className="font-medium">@giacomoni.com.br</span>
              </p>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
