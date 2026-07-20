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

export const Route = createFileRoute("/_authenticated/api-keys")({
  component: ApiKeysPage,
});

function ApiKeysPage() {
  const qc = useQueryClient();
  const { activeOrg } = useOrg();
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const [showKey, setShowKey] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["api-keys", activeOrg?.id],
    enabled: !!activeOrg,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("api_keys")
        .select("id, name, key_prefix, revoked, created_at, last_used_at")
        .eq("org_id", activeOrg!.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      const { data: userData } = await supabase.auth.getUser();
      const user = userData.user;
      if (!user) throw new Error("Não autenticado");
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
      toast.success("Chave revogada");
      qc.invalidateQueries({ queryKey: ["api-keys"] });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Chaves de API</h1>
          <p className="text-sm text-muted-foreground">
            Escopadas à organização{" "}
            <span className="font-medium text-foreground">{activeOrg?.name ?? "—"}</span>. Use no
            header <code>X-API-Key</code> ao chamar a API do agente.
          </p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="mr-1 h-4 w-4" /> Nova chave
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Nova chave de API</DialogTitle>
            </DialogHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                create.mutate();
              }}
              className="space-y-3"
            >
              <div className="space-y-1.5">
                <Label>Nome</Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex.: Claude Code do MacBook"
                  required
                />
              </div>
              <DialogFooter>
                <Button type="submit" disabled={create.isPending || !name.trim()}>
                  Gerar chave
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {isLoading ? (
        <Skeleton className="h-32 w-full rounded-lg" />
      ) : data && data.length > 0 ? (
        <div className="overflow-hidden rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-2">Nome</th>
                <th className="px-4 py-2">Prefixo</th>
                <th className="px-4 py-2">Criada</th>
                <th className="px-4 py-2">Último uso</th>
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
                          revogada
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{k.key_prefix}…</td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {format(new Date(k.created_at), "dd/MM/yyyy", { locale: ptBR })}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {k.last_used_at
                      ? format(new Date(k.last_used_at), "dd/MM/yyyy HH:mm", {
                          locale: ptBR,
                        })
                      : "nunca"}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {!k.revoked && (
                      <Button variant="ghost" size="sm" onClick={() => revoke.mutate(k.id)}>
                        Revogar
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
          Nenhuma chave ainda. Gere uma para conectar seu agente.
        </div>
      )}

      <Dialog open={!!showKey} onOpenChange={(v) => !v && setShowKey(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Copie sua chave agora</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Esta é a única vez que a chave será exibida. Guarde-a em local seguro.
          </p>
          <div className="flex items-center gap-2 rounded-md border bg-muted p-3 font-mono text-sm">
            <code className="flex-1 break-all">{showKey}</code>
            <Button
              size="icon"
              variant="ghost"
              onClick={() => {
                navigator.clipboard.writeText(showKey!);
                toast.success("Chave copiada");
              }}
            >
              <Copy className="h-4 w-4" />
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setShowKey(null)}>Entendi</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
