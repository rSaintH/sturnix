import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { ptBR, enUS } from "date-fns/locale";
import { toast } from "sonner";
import { Zap } from "lucide-react";
import { supabase } from "@/lib/supabase-browser";
import { useAuth } from "@/hooks/use-auth";
import { useT, useLocale } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const KIND = "deployment_failed";

const DEFAULT_TITLE = "Deploy failed: {{environment}} @ {{short_sha}}";

const DEFAULT_PROMPT = `The Vercel deployment of {{repo}} failed.

- environment: {{environment}}
- state: {{state}}
- commit: {{commit_sha}}
- git ref: {{git_ref}}
- provider message: {{description}}
- logs: {{log_url}}

Reproduce the build at that commit, find the root cause of the failure, and fix
it. Keep the change minimal and scoped to the failure; do not refactor unrelated
code. Open a PR with the fix and explain the root cause in the description.`;

const VARIABLES = [
  "repo",
  "system",
  "environment",
  "state",
  "commit_sha",
  "short_sha",
  "git_ref",
  "description",
  "log_url",
  "environment_url",
];

type SystemInfo = {
  id: string;
  name: string;
  repo: string | null;
  require_signed_task: boolean;
};

export function DeployFailureTriggerDialog({
  system,
  orgId,
}: {
  system: SystemInfo;
  orgId: string;
}) {
  const t = useT("system");
  const { locale } = useLocale();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);

  const [enabled, setEnabled] = useState(true);
  const [requiresApproval, setRequiresApproval] = useState(true);
  const [environments, setEnvironments] = useState("");
  const [priority, setPriority] = useState("0");
  const [titleTemplate, setTitleTemplate] = useState(DEFAULT_TITLE);
  const [promptTemplate, setPromptTemplate] = useState(DEFAULT_PROMPT);

  const { data: trigger, isLoading } = useQuery({
    queryKey: ["system-trigger", orgId, system.id, KIND],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("system_triggers")
        .select(
          "id, enabled, environments, priority, requires_approval, title_template, prompt_template",
        )
        .eq("org_id", orgId)
        .eq("system_id", system.id)
        .eq("kind", KIND)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { data: firings } = useQuery({
    queryKey: ["trigger-firings", trigger?.id],
    enabled: open && !!trigger?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("trigger_firings")
        .select("id, status, reason, task_id, created_at")
        .eq("trigger_id", trigger!.id)
        .order("created_at", { ascending: false })
        .limit(5);
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    if (!open || isLoading) return;
    setEnabled(trigger?.enabled ?? true);
    setRequiresApproval(trigger?.requires_approval ?? true);
    setEnvironments((trigger?.environments ?? []).join(", "));
    setPriority(String(trigger?.priority ?? 0));
    setTitleTemplate(trigger?.title_template ?? DEFAULT_TITLE);
    setPromptTemplate(trigger?.prompt_template ?? DEFAULT_PROMPT);
  }, [open, isLoading, trigger]);

  const save = useMutation({
    mutationFn: async () => {
      const parsedPriority = Number(priority);
      if (!Number.isInteger(parsedPriority) || parsedPriority < 0 || parsedPriority > 9) {
        throw new Error(t("triggerPriorityError"));
      }
      const envList = environments
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      const payload = {
        enabled,
        requires_approval: requiresApproval,
        environments: envList.length ? envList : null,
        priority: parsedPriority,
        title_template: titleTemplate.trim(),
        prompt_template: promptTemplate.trim(),
      };

      if (trigger?.id) {
        const { error } = await supabase
          .from("system_triggers")
          .update(payload)
          .eq("id", trigger.id)
          .eq("org_id", orgId);
        if (error) throw error;
        return;
      }
      const { error } = await supabase.from("system_triggers").insert({
        ...payload,
        org_id: orgId,
        system_id: system.id,
        kind: KIND,
        // O guard no banco reescreve created_by com auth.uid(); enviamos o mesmo
        // valor porque a coluna é NOT NULL.
        created_by: user!.id,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("triggerSaved"));
      qc.invalidateQueries({ queryKey: ["system-trigger", orgId, system.id, KIND] });
      setOpen(false);
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const remove = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("system_triggers")
        .delete()
        .eq("id", trigger!.id)
        .eq("org_id", orgId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("triggerRemoved"));
      qc.invalidateQueries({ queryKey: ["system-trigger", orgId, system.id, KIND] });
      setOpen(false);
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Zap className="mr-1 h-4 w-4" /> {t("triggersButton")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("triggerTitle", { name: system.name })}</DialogTitle>
        </DialogHeader>

        {isLoading ? (
          <Skeleton className="h-64 w-full rounded-lg" />
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
            className="space-y-4"
          >
            <p className="text-sm text-muted-foreground">{t("triggerIntro")}</p>

            {!system.repo && (
              <p className="rounded-md bg-status-failed/10 px-2.5 py-1.5 text-xs text-status-failed">
                {t("triggerNoRepoWarn")}
              </p>
            )}

            <div className="flex items-center justify-between rounded-lg border p-3">
              <div>
                <Label htmlFor="trigger-enabled">{t("triggerEnabled")}</Label>
                <p className="text-xs text-muted-foreground">{t("triggerEnabledHelp")}</p>
              </div>
              <Switch id="trigger-enabled" checked={enabled} onCheckedChange={setEnabled} />
            </div>

            <div className="rounded-lg border p-3">
              <div className="flex items-center justify-between">
                <div>
                  <Label htmlFor="trigger-approval">{t("triggerApproval")}</Label>
                  <p className="text-xs text-muted-foreground">{t("triggerApprovalHelp")}</p>
                </div>
                <Switch
                  id="trigger-approval"
                  checked={requiresApproval}
                  onCheckedChange={setRequiresApproval}
                />
              </div>
              {!requiresApproval && (
                <p className="mt-2 rounded-md bg-status-failed/10 px-2.5 py-1.5 text-xs text-status-failed">
                  {t("triggerApprovalWarn")}
                </p>
              )}
            </div>

            <p className="rounded-md bg-muted px-2.5 py-1.5 text-xs text-muted-foreground">
              {system.require_signed_task ? t("triggerSignedBlocked") : t("triggerUnsigned")}
            </p>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="trigger-envs">{t("triggerEnvironments")}</Label>
                <Input
                  id="trigger-envs"
                  value={environments}
                  onChange={(e) => setEnvironments(e.target.value)}
                  placeholder="production, preview"
                />
                <p className="text-xs text-muted-foreground">{t("triggerEnvironmentsHelp")}</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="trigger-priority">{t("triggerPriority")}</Label>
                <Input
                  id="trigger-priority"
                  type="number"
                  min={0}
                  max={9}
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">{t("triggerPriorityHelp")}</p>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="trigger-title">{t("triggerTitleTemplate")}</Label>
              <Input
                id="trigger-title"
                value={titleTemplate}
                onChange={(e) => setTitleTemplate(e.target.value)}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="trigger-prompt">{t("triggerPromptTemplate")}</Label>
              <Textarea
                id="trigger-prompt"
                value={promptTemplate}
                onChange={(e) => setPromptTemplate(e.target.value)}
                rows={12}
                className="font-mono text-xs"
                required
              />
              <p className="text-xs text-muted-foreground">
                {t("triggerVariables")}{" "}
                <code className="text-[11px]">
                  {VARIABLES.map((name) => `{{${name}}}`).join(" ")}
                </code>
              </p>
            </div>

            {!!firings?.length && (
              <div className="rounded-lg border">
                <p className="border-b px-3 py-2 text-xs font-semibold">{t("triggerHistory")}</p>
                <ul className="divide-y text-xs">
                  {firings.map((firing) => (
                    <li
                      key={firing.id}
                      className="flex items-center justify-between gap-2 px-3 py-2"
                    >
                      <span className="min-w-0 truncate">
                        {firing.status === "created" ? t("triggerFiringCreated") : firing.status}
                        {firing.reason ? ` — ${firing.reason}` : ""}
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-muted-foreground">
                        {formatDistanceToNow(new Date(firing.created_at), {
                          addSuffix: true,
                          locale: locale === "pt" ? ptBR : enUS,
                        })}
                        {firing.task_id && (
                          <Link
                            to="/task/$id"
                            params={{ id: firing.task_id }}
                            className="font-medium text-primary hover:underline"
                          >
                            {t("triggerFiringTask")}
                          </Link>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <DialogFooter className="gap-2 sm:justify-between">
              {trigger?.id ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate()}
                >
                  {t("triggerRemove")}
                </Button>
              ) : (
                <span />
              )}
              <Button type="submit" disabled={save.isPending || !user}>
                {t("save")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
