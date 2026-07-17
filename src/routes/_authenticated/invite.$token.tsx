import { createFileRoute, Link, useNavigate, useParams } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useOrg } from "@/hooks/use-org";
import { supabase } from "@/lib/supabase-browser";

export const Route = createFileRoute("/_authenticated/invite/$token")({
  component: AcceptInvitePage,
});

function AcceptInvitePage() {
  const { token } = useParams({ from: "/_authenticated/invite/$token" });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { setActiveOrg } = useOrg();
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const { data, error: acceptError } = await supabase.rpc("accept_org_invite", {
        p_token: token,
      });
      if (acceptError) {
        setError(acceptError.message);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["org-memberships"] });
      setActiveOrg(data);
      navigate({ to: "/dashboard", replace: true });
    })();
  }, [navigate, queryClient, setActiveOrg, token]);

  if (!error) {
    return (
      <div className="mx-auto max-w-lg space-y-3 text-center">
        <Skeleton className="mx-auto h-12 w-12 rounded-full" />
        <p className="text-sm text-muted-foreground">Aceitando convite…</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg rounded-lg border bg-card p-6 text-center">
      <h1 className="text-lg font-semibold">Não foi possível aceitar o convite</h1>
      <p className="mt-2 text-sm text-destructive">{error}</p>
      <Button asChild className="mt-5">
        <Link to="/onboarding">Ir para organizações</Link>
      </Button>
    </div>
  );
}
