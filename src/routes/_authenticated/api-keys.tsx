import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/lib/supabase-browser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Plus, Copy, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { randomApiKey, sha256Hex } from "@/lib/slug";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useOrg } from "@/hooks/use-org";
import { useT } from "@/lib/i18n";
import { usePageTitle } from "@/lib/page-title";

export const Route = createFileRoute("/_authenticated/api-keys")({
  component: ApiKeysPage,
});

function ApiKeysPage() {
  const t = useT("apiKeys");
  usePageTitle(t("title"));
  const qc = useQueryClient();
  const { activeOrg, activeRole } = useOrg();
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const [showKey, setShowKey] = useState<string | null>(null);

  const isAdmin = activeRole === "admin" || activeRole === "owner";

  const { data, isLoading } = useQuery({
    queryKey: ["api-keys", activeOrg?.id],
    enabled: !!activeOrg,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("api_keys")
        .select("id, name, key_prefix, revoked, created_at, last_used_at, user_id")
        .eq("org_id", activeOrg!.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  // Admin/owner enxergam o dono (email) de cada chave da org. Member não
  // precisa (só vê as próprias) — a query só roda para admin.
  const { data: memberEmails } = useQuery({
    queryKey: ["org-member-emails", activeOrg?.id],
    enabled: !!activeOrg && isAdmin,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("org_members_with_email", {
        p_org: activeOrg!.id,
      });
      if (error) throw error;
      const map: Record<string, string> = {};
      for (const m of data ?? []) map[m.user_id] = m.email;
      return map;
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      const { data: userData } = await supabase.auth.getUser();
      const user = userData.user;
      if (!user) throw new Error(t("notAuthenticated"));
      const key = randomApiKey();
      const hash = await sha256Hex(key);
      const { error } = await supabase.from("api_keys").insert({
        user_id: user.id,
        org_id: activeOrg!.id,
        name,
        key_hash: hash,
        key_prefix: key.slice(0, 8),
      });
      if (error) throw error;
      return key;
    },
    onSuccess: (key) => {
      qc.invalidateQueries({ queryKey: ["api-keys"] });
      setShowKey(key);
      setOpen(false);
      setName("");
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const revoke = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("api_keys")
        .update({ revoked: true })
        .eq("id", id)
        .eq("org_id", activeOrg!.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("keyRevoked"));
      qc.invalidateQueries({ queryKey: ["api-keys"] });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-end">
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="mr-1 h-4 w-4" /> {t("newKey")}
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("newKeyTitle")}</DialogTitle>
            </DialogHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                create.mutate();
              }}
              className="space-y-3"
            >
              <div className="space-y-1.5">
                <Label>{t("nameLabel")}</Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("namePlaceholder")}
                  required
                />
              </div>
              <DialogFooter>
                <Button type="submit" disabled={create.isPending || !name.trim()}>
                  {t("generateKey")}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {isLoading ? (
        <Skeleton className="h-32 w-full rounded-lg" />
      ) : data && data.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-2">{t("colName")}</th>
                {isAdmin && <th className="px-4 py-2">{t("colOwner")}</th>}
                <th className="px-4 py-2">{t("colPrefix")}</th>
                <th className="px-4 py-2">{t("colCreated")}</th>
                <th className="px-4 py-2">{t("colLastUsed")}</th>
                <th className="px-4 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {data.map((k) => (
                <tr key={k.id} className={k.revoked ? "opacity-50" : ""}>
                  <td className="px-4 py-3 font-medium">
                    <div className="flex items-center gap-2">
                      <KeyRound className="h-4 w-4 text-muted-foreground" />
                      {k.name}
                      {k.revoked && (
                        <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-xs text-destructive">
                          {t("revokedBadge")}
                        </span>
                      )}
                    </div>
                  </td>
                  {isAdmin && (
                    <td className="px-4 py-3 text-muted-foreground">
                      {memberEmails?.[k.user_id] ?? t("unknownOwner")}
                    </td>
                  )}
                  <td className="px-4 py-3 font-mono text-xs">{k.key_prefix}…</td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {format(new Date(k.created_at), "dd/MM/yyyy", { locale: ptBR })}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {k.last_used_at
                      ? format(new Date(k.last_used_at), "dd/MM/yyyy HH:mm", {
                          locale: ptBR,
                        })
                      : t("never")}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {!k.revoked && (
                      <Button variant="ghost" size="sm" onClick={() => revoke.mutate(k.id)}>
                        {t("revoke")}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
          {t("emptyState")}
        </div>
      )}

      <Dialog open={!!showKey} onOpenChange={(v) => !v && setShowKey(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("copyKeyNow")}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">{t("copyKeyWarning")}</p>
          <div className="flex items-center gap-2 rounded-md border bg-muted p-3 font-mono text-sm">
            <code className="flex-1 break-all">{showKey}</code>
            <Button
              size="icon"
              variant="ghost"
              onClick={() => {
                navigator.clipboard.writeText(showKey!);
                toast.success(t("keyCopied"));
              }}
            >
              <Copy className="h-4 w-4" />
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setShowKey(null)}>{t("gotIt")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
