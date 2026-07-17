import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Building2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useOrg } from "@/hooks/use-org";
import { slugify } from "@/lib/slug";
import { supabase } from "@/lib/supabase-browser";

export const Route = createFileRoute("/_authenticated/onboarding")({ component: OnboardingPage });

function OnboardingPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { setActiveOrg } = useOrg();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);

  useEffect(() => {
    if (!slugEdited) setSlug(slugify(name));
  }, [name, slugEdited]);

  const { data: invites = [] } = useQuery({
    queryKey: ["pending-org-invites"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("org_invites")
        .select("id, kind, role, orgs(name)")
        .is("accepted_at", null);
      if (error) throw error;
      return (data ?? []).filter((invite) => invite.kind === "email");
    },
  });

  const enterOrg = async (orgId: string) => {
    await queryClient.invalidateQueries({ queryKey: ["org-memberships"] });
    setActiveOrg(orgId);
    navigate({ to: "/dashboard" });
  };

  const accept = useMutation({
    mutationFn: async (inviteId: string) => {
      const { data, error } = await supabase.rpc("accept_org_invite", {
        p_invite_id: inviteId,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: enterOrg,
    onError: (error) => toast.error(error.message),
  });

  const create = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("create_org", {
        p_name: name,
        p_slug: slug,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: enterOrg,
    onError: (error) => toast.error(error.message),
  });

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Organizações</h1>
        <p className="text-sm text-muted-foreground">
          Aceite um convite pendente ou crie uma organização para começar.
        </p>
      </div>

      {invites.length > 0 && (
        <section className="rounded-lg border bg-card p-5">
          <h2 className="text-sm font-semibold">Convites pendentes</h2>
          <div className="mt-3 space-y-2">
            {invites.map((invite) => (
              <div
                key={invite.id}
                className="flex items-center justify-between gap-4 rounded-md border p-3"
              >
                <div>
                  <p className="font-medium">{invite.orgs?.name ?? "Organização"}</p>
                  <p className="text-xs text-muted-foreground">Papel: {invite.role}</p>
                </div>
                <Button
                  size="sm"
                  onClick={() => accept.mutate(invite.id)}
                  disabled={accept.isPending}
                >
                  Aceitar
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-lg border bg-card p-5">
        <div className="flex items-center gap-2">
          <Building2 className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold">Criar organização</h2>
        </div>
        <form
          className="mt-4 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="org-name">Nome</Label>
            <Input
              id="org-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Minha empresa"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="org-slug">Slug</Label>
            <Input
              id="org-slug"
              value={slug}
              onChange={(event) => {
                setSlugEdited(true);
                setSlug(slugify(event.target.value));
              }}
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              required
            />
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={create.isPending || !name.trim() || !slug}>
              {create.isPending ? "Criando…" : "Criar organização"}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
