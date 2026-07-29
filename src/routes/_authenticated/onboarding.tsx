import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Building2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useOrg } from "@/hooks/use-org";
import { useT } from "@/lib/i18n";
import { usePageTitle } from "@/lib/page-title";
import { slugify } from "@/lib/slug";
import { supabase } from "@/lib/supabase-browser";

export const Route = createFileRoute("/_authenticated/onboarding")({ component: OnboardingPage });

function OnboardingPage() {
  const t = useT("onboarding");
  usePageTitle(t("title"));
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeRole, setActiveOrg } = useOrg();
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
      {invites.length > 0 && (
        <section className="rounded-lg border bg-card p-5">
          <h2 className="text-sm font-semibold">{t("pendingInvites")}</h2>
          <div className="mt-3 space-y-2">
            {invites.map((invite) => (
              <div
                key={invite.id}
                className="flex items-center justify-between gap-4 rounded-md border p-3"
              >
                <div>
                  <p className="font-medium">{invite.orgs?.name ?? t("orgFallback")}</p>
                  <p className="text-xs text-muted-foreground">
                    {t("roleLabel", { role: invite.role })}
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => accept.mutate(invite.id)}
                  disabled={accept.isPending}
                >
                  {t("accept")}
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}

      {activeRole !== "requester" && (
        <section className="rounded-lg border bg-card p-5">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold">{t("createOrg")}</h2>
          </div>
          <form
            className="mt-4 space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              create.mutate();
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="org-name">{t("nameLabel")}</Label>
              <Input
                id="org-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t("namePlaceholder")}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="org-slug">{t("slugLabel")}</Label>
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
                {create.isPending ? t("creating") : t("createOrg")}
              </Button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
