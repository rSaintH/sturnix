import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/lib/supabase-browser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { RepoPicker } from "@/components/repo-picker";
import { slugify } from "@/lib/slug";
import { toast } from "sonner";
import { useOrg } from "@/hooks/use-org";
import { useT } from "@/lib/i18n";
import { usePageTitle } from "@/lib/page-title";

export const Route = createFileRoute("/_authenticated/new-system")({
  component: NewSystem,
});

function NewSystem() {
  const t = useT("newSystem");
  usePageTitle(t("pageTitle"));
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { activeOrg } = useOrg();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [repo, setRepo] = useState("");
  const [requirePr, setRequirePr] = useState(true);
  const [requireSignedTask, setRequireSignedTask] = useState(false);

  const create = useMutation({
    mutationFn: async () => {
      const { data: userData } = await supabase.auth.getUser();
      const user = userData.user;
      if (!user) throw new Error(t("notAuthenticated"));

      const trimmedRepo = repo.trim();
      if (trimmedRepo && !/^[\w.-]+\/[\w.-]+$/.test(trimmedRepo)) {
        throw new Error(t("repoFormat"));
      }

      const baseSlug = slugify(name);
      let slug = baseSlug;
      let n = 2;
      while (true) {
        const { data: existing } = await supabase
          .from("systems")
          .select("id")
          .eq("org_id", activeOrg!.id)
          .eq("slug", slug)
          .maybeSingle();
        if (!existing) break;
        slug = `${baseSlug}-${n++}`;
      }

      const { error } = await supabase.from("systems").insert({
        user_id: user.id,
        org_id: activeOrg!.id,
        name,
        slug,
        description: description || null,
        repo: trimmedRepo || null,
        require_pr: requirePr,
        require_signed_task: requireSignedTask,
      });
      if (error) throw error;
      return slug;
    },
    onSuccess: (slug) => {
      toast.success(t("systemCreated"));
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["systems-selector"] });
      navigate({ to: "/system/$slug", params: { slug }, search: { tab: "pending" } });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  if (!activeOrg) {
    return <p className="text-sm text-muted-foreground">{t("selectOrg")}</p>;
  }

  return (
    <div className="mx-auto max-w-2xl">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
        className="space-y-5"
      >
        <div className="space-y-1.5">
          <Label htmlFor="name">{t("name")}</Label>
          <Input
            id="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("namePlaceholder")}
            required
          />
          {name && (
            <p className="text-xs text-muted-foreground">
              {t("slugLabel")} <code>{slugify(name)}</code>
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="desc">{t("descriptionOptional")}</Label>
          <Textarea
            id="desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
          />
        </div>

        <div className="space-y-1.5">
          <Label>{t("repoOptional")}</Label>
          <RepoPicker value={repo} onChange={setRepo} orgId={activeOrg.id} />
          <p className="text-xs text-muted-foreground">{t("repoHelp")}</p>
        </div>

        <div className="rounded-lg border p-3">
          <div className="flex items-center justify-between">
            <div>
              <Label htmlFor="require-pr">{t("requirePr")}</Label>
              <p className="text-xs text-muted-foreground">{t("requirePrHelp")}</p>
            </div>
            <Switch id="require-pr" checked={requirePr} onCheckedChange={setRequirePr} />
          </div>
          {!requirePr && (
            <p className="mt-2 rounded-md bg-status-failed/10 px-2.5 py-1.5 text-xs text-status-failed">
              {t("requirePrWarn")}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between rounded-lg border p-3">
          <div>
            <Label htmlFor="require-signed">{t("requireSigned")}</Label>
            <p className="text-xs text-muted-foreground">{t("requireSignedHelp")}</p>
          </div>
          <Switch
            id="require-signed"
            checked={requireSignedTask}
            onCheckedChange={setRequireSignedTask}
          />
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => navigate({ to: "/dashboard" })}>
            {t("cancel")}
          </Button>
          <Button type="submit" disabled={create.isPending || !name.trim()}>
            {t("createSystem")}
          </Button>
        </div>
      </form>
    </div>
  );
}
