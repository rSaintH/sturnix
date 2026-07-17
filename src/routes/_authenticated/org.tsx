import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Copy, Link2, Mail, Trash2, UserMinus } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useOrg, type OrgRole } from "@/hooks/use-org";
import { supabase } from "@/lib/supabase-browser";

export const Route = createFileRoute("/_authenticated/org")({ component: OrgSettingsPage });

type InviteRole = "admin" | "member";

function OrgSettingsPage() {
  const { activeOrg, activeRole } = useOrg();

  if (!activeOrg) return <Skeleton className="h-64 w-full rounded-lg" />;
  if (activeRole !== "admin" && activeRole !== "owner") {
    return (
      <div className="rounded-lg border bg-card p-8 text-center">
        <h1 className="text-lg font-semibold">Acesso negado</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Apenas administradores e owners podem alterar esta organização.
        </p>
      </div>
    );
  }

  return <OrgAdminSettings org={activeOrg} activeRole={activeRole} />;
}

function OrgAdminSettings({
  org,
  activeRole,
}: {
  org: { id: string; name: string; slug: string; allowed_domains: string[] | null };
  activeRole: OrgRole;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState(org.name);
  const [domains, setDomains] = useState((org.allowed_domains ?? []).join(", "));
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<InviteRole>("member");
  const [linkRole, setLinkRole] = useState<InviteRole>("member");
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");

  useEffect(() => {
    setName(org.name);
    setDomains((org.allowed_domains ?? []).join(", "));
    setGeneratedLink(null);
  }, [org]);

  const { data: members = [], isLoading: loadingMembers } = useQuery({
    queryKey: ["org-members", org.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("org_members_with_email", { p_org: org.id });
      if (error) throw error;
      return data;
    },
  });

  const { data: invites = [] } = useQuery({
    queryKey: ["org-invites", org.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("org_invites")
        .select("id, kind, email, role, expires_at, created_at")
        .eq("org_id", org.id)
        .is("accepted_at", null)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const saveOrg = useMutation({
    mutationFn: async () => {
      const allowedDomains = domains
        .split(",")
        .map((domain) => domain.trim().toLowerCase())
        .filter(Boolean);
      const { error } = await supabase
        .from("orgs")
        .update({
          name: name.trim(),
          allowed_domains: allowedDomains.length ? allowedDomains : null,
        })
        .eq("id", org.id);
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success("Organização atualizada");
      setGeneratedLink(null);
      await queryClient.invalidateQueries({ queryKey: ["org-memberships"] });
    },
    onError: (error) => toast.error(error.message),
  });

  const updateRole = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: OrgRole }) => {
      const { error } = await supabase
        .from("org_members")
        .update({ role })
        .eq("org_id", org.id)
        .eq("user_id", userId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Papel atualizado");
      void queryClient.invalidateQueries({ queryKey: ["org-members", org.id] });
      void queryClient.invalidateQueries({ queryKey: ["org-memberships"] });
    },
    onError: (error) => toast.error(error.message),
  });

  const removeMember = useMutation({
    mutationFn: async (userId: string) => {
      const { error } = await supabase
        .from("org_members")
        .delete()
        .eq("org_id", org.id)
        .eq("user_id", userId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Membro removido");
      void queryClient.invalidateQueries({ queryKey: ["org-members", org.id] });
      void queryClient.invalidateQueries({ queryKey: ["org-memberships"] });
    },
    onError: (error) => toast.error(error.message),
  });

  const createEmailInvite = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("create_org_invite", {
        p_org: org.id,
        p_kind: "email",
        p_email: inviteEmail,
        p_role: inviteRole,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Convite registrado");
      setInviteEmail("");
      void queryClient.invalidateQueries({ queryKey: ["org-invites", org.id] });
    },
    onError: (error) => toast.error(error.message),
  });

  const createLinkInvite = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("create_org_invite", {
        p_org: org.id,
        p_kind: "link",
        p_email: null,
        p_role: linkRole,
      });
      if (error) throw error;
      if (
        !data ||
        typeof data !== "object" ||
        Array.isArray(data) ||
        typeof data.token !== "string"
      ) {
        throw new Error("token_not_returned");
      }
      return `${window.location.origin}/invite/${data.token}`;
    },
    onSuccess: (link) => {
      setGeneratedLink(link);
      void queryClient.invalidateQueries({ queryKey: ["org-invites", org.id] });
    },
    onError: (error) => toast.error(error.message),
  });

  const cancelInvite = useMutation({
    mutationFn: async (inviteId: string) => {
      const { error } = await supabase
        .from("org_invites")
        .delete()
        .eq("org_id", org.id)
        .eq("id", inviteId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Convite cancelado");
      void queryClient.invalidateQueries({ queryKey: ["org-invites", org.id] });
    },
    onError: (error) => toast.error(error.message),
  });

  const deleteOrg = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("orgs").delete().eq("id", org.id);
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success("Organização excluída");
      await queryClient.invalidateQueries({ queryKey: ["org-memberships"] });
      navigate({ to: "/onboarding" });
    },
    onError: (error) => toast.error(error.message),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Configurações da organização</h1>
        <p className="text-sm text-muted-foreground">{org.slug}</p>
      </div>

      <section className="rounded-lg border bg-card p-5">
        <h2 className="text-sm font-semibold">Dados da organização</h2>
        <form
          className="mt-4 grid gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            saveOrg.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="settings-name">Nome</Label>
            <Input
              id="settings-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="settings-domains">Domínios permitidos</Label>
            <Input
              id="settings-domains"
              value={domains}
              onChange={(event) => setDomains(event.target.value)}
              placeholder="empresa.com.br, parceira.com"
            />
            <p className="text-xs text-muted-foreground">
              Separe por vírgulas. Vazio permite qualquer domínio e links de convite.
            </p>
          </div>
          <div className="sm:col-span-2 sm:text-right">
            <Button type="submit" disabled={saveOrg.isPending || !name.trim()}>
              Salvar alterações
            </Button>
          </div>
        </form>
      </section>

      <section className="rounded-lg border bg-card">
        <div className="border-b p-5">
          <h2 className="text-sm font-semibold">Membros</h2>
          <p className="text-xs text-muted-foreground">Gerencie papéis e acesso à organização.</p>
        </div>
        {loadingMembers ? (
          <div className="p-5">
            <Skeleton className="h-24 w-full" />
          </div>
        ) : (
          <div className="divide-y">
            {members.map((member) => (
              <div key={member.user_id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{member.email}</p>
                  <p className="text-xs text-muted-foreground">
                    Desde {new Date(member.created_at).toLocaleDateString("pt-BR")}
                  </p>
                </div>
                <Select
                  value={member.role}
                  onValueChange={(role) =>
                    updateRole.mutate({ userId: member.user_id, role: role as OrgRole })
                  }
                >
                  <SelectTrigger className="w-32">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="owner">Owner</SelectItem>
                    <SelectItem value="admin">Admin</SelectItem>
                    <SelectItem value="member">Member</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remover ${member.email}`}
                  onClick={() => removeMember.mutate(member.user_id)}
                >
                  <UserMinus className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-lg border bg-card p-5">
        <h2 className="text-sm font-semibold">Convites</h2>
        <form
          className="mt-4 flex flex-col gap-2 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            createEmailInvite.mutate();
          }}
        >
          <Input
            type="email"
            value={inviteEmail}
            onChange={(event) => setInviteEmail(event.target.value)}
            placeholder="pessoa@empresa.com"
            required
            className="flex-1"
          />
          <RoleSelect value={inviteRole} onChange={setInviteRole} />
          <Button type="submit" disabled={createEmailInvite.isPending || !inviteEmail}>
            <Mail className="mr-1 h-4 w-4" /> Convidar por email
          </Button>
        </form>

        {!org.allowed_domains && (
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <RoleSelect value={linkRole} onChange={setLinkRole} />
            <Button
              type="button"
              variant="outline"
              onClick={() => createLinkInvite.mutate()}
              disabled={createLinkInvite.isPending}
            >
              <Link2 className="mr-1 h-4 w-4" /> Gerar link de convite
            </Button>
          </div>
        )}

        {generatedLink && (
          <div className="mt-3 rounded-md border bg-muted p-3">
            <p className="text-xs text-muted-foreground">
              Copie agora: o token não será mostrado novamente.
            </p>
            <div className="mt-1 flex items-center gap-2">
              <code className="min-w-0 flex-1 break-all text-xs">{generatedLink}</code>
              <Button
                size="icon"
                variant="ghost"
                onClick={() => {
                  void navigator.clipboard.writeText(generatedLink);
                  toast.success("Link copiado");
                }}
              >
                <Copy className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}

        {invites.length > 0 && (
          <div className="mt-5 divide-y rounded-md border">
            {invites.map((invite) => (
              <div key={invite.id} className="flex items-center gap-3 p-3 text-sm">
                {invite.kind === "email" ? (
                  <Mail className="h-4 w-4" />
                ) : (
                  <Link2 className="h-4 w-4" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {invite.kind === "email" ? invite.email : "Link de convite"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {invite.role} · expira em{" "}
                    {new Date(invite.expires_at).toLocaleDateString("pt-BR")}
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => cancelInvite.mutate(invite.id)}>
                  Cancelar
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      {activeRole === "owner" && (
        <section className="rounded-lg border border-destructive/40 bg-card p-5">
          <h2 className="text-sm font-semibold text-destructive">Zona de perigo</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Excluir a organização remove todos os sistemas, tarefas, anexos e chaves vinculados.
          </p>
          <AlertDialog onOpenChange={(open) => !open && setDeleteConfirmation("")}>
            <AlertDialogTrigger asChild>
              <Button variant="destructive" className="mt-4">
                <Trash2 className="mr-1 h-4 w-4" /> Excluir organização
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Excluir {org.name}?</AlertDialogTitle>
                <AlertDialogDescription>
                  Digite <strong>{org.slug}</strong> para confirmar. Esta ação não pode ser
                  desfeita.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <Input
                value={deleteConfirmation}
                onChange={(event) => setDeleteConfirmation(event.target.value)}
                placeholder={org.slug}
              />
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  disabled={deleteConfirmation !== org.slug || deleteOrg.isPending}
                  onClick={() => deleteOrg.mutate()}
                >
                  Excluir definitivamente
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </section>
      )}
    </div>
  );
}

function RoleSelect({
  value,
  onChange,
}: {
  value: InviteRole;
  onChange: (role: InviteRole) => void;
}) {
  return (
    <Select value={value} onValueChange={(role) => onChange(role as InviteRole)}>
      <SelectTrigger className="w-full sm:w-32">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="member">Member</SelectItem>
        <SelectItem value="admin">Admin</SelectItem>
      </SelectContent>
    </Select>
  );
}
