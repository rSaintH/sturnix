import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { BadgeCheck, Copy, Clock, Link2, Mail, Trash2, UserMinus } from "lucide-react";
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
import { Switch } from "@/components/ui/switch";
import { useOrg, type OrgRole } from "@/hooks/use-org";
import { supabase } from "@/lib/supabase-browser";
import { useT } from "@/lib/i18n";

export const Route = createFileRoute("/_authenticated/org")({ component: OrgSettingsPage });

type InviteRole = "admin" | "member" | "requester";

// Mesmo conjunto aceito pela edge function org-domain (RFC 2142).
const ROLE_MAILBOXES = ["admin", "administrator", "hostmaster", "postmaster", "webmaster"] as const;

function OrgSettingsPage() {
  const t = useT("org");
  const { activeOrg, activeRole } = useOrg();

  if (!activeOrg) return <Skeleton className="h-64 w-full rounded-lg" />;
  if (activeRole !== "admin" && activeRole !== "owner") {
    return (
      <div className="rounded-lg border bg-card p-8 text-center">
        <h1 className="text-lg font-semibold">{t("accessDenied")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("accessDeniedDesc")}</p>
      </div>
    );
  }

  return <OrgAdminSettings org={activeOrg} activeRole={activeRole} />;
}

function OrgAdminSettings({
  org,
  activeRole,
}: {
  org: { id: string; name: string; slug: string };
  activeRole: OrgRole;
}) {
  const t = useT("org");
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState(org.name);
  const [newDomain, setNewDomain] = useState("");
  const [mailboxes, setMailboxes] = useState<Record<string, string>>({});
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<InviteRole>("member");
  const [linkRole, setLinkRole] = useState<InviteRole>("member");
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");

  useEffect(() => {
    setName(org.name);
    setNewDomain("");
    setGeneratedLink(null);
  }, [org]);

  const { data: domains = [] } = useQuery({
    queryKey: ["org-domains", org.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("org_domains")
        .select(
          "id, domain, verified_at, verified_email, auto_join, auto_join_role, challenge_email, challenge_sent_at, challenge_expires_at",
        )
        .eq("org_id", org.id)
        .order("domain");
      if (error) throw error;
      return data;
    },
  });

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
      const { error } = await supabase.from("orgs").update({ name: name.trim() }).eq("id", org.id);
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success(t("orgUpdated"));
      setGeneratedLink(null);
      await queryClient.invalidateQueries({ queryKey: ["org-memberships"] });
    },
    onError: (error) => toast.error(error.message),
  });

  const invalidateDomains = () =>
    queryClient.invalidateQueries({ queryKey: ["org-domains", org.id] });

  const addDomain = useMutation({
    mutationFn: async () => {
      const domain = newDomain.trim().toLowerCase().replace(/^@/, "");
      const { error } = await supabase.from("org_domains").insert({ org_id: org.id, domain });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("domainAdded"));
      setNewDomain("");
      void invalidateDomains();
    },
    onError: (error) => toast.error(error.message),
  });

  const sendChallenge = useMutation({
    mutationFn: async (domainId: string) => {
      const { data, error } = await supabase.functions.invoke("org-domain", {
        body: {
          action: "send_challenge",
          org_id: org.id,
          domain_id: domainId,
          mailbox: mailboxes[domainId] ?? "postmaster",
        },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      return data as { sent_to: string };
    },
    onSuccess: (data) => {
      toast.success(t("challengeSent", { email: data.sent_to }));
      void invalidateDomains();
    },
    onError: (error) => toast.error(error.message),
  });

  const setAutoJoin = useMutation({
    mutationFn: async ({
      domainId,
      autoJoin,
      role,
    }: {
      domainId: string;
      autoJoin?: boolean;
      role?: InviteRole;
    }) => {
      const patch: { auto_join?: boolean; auto_join_role?: string } = {};
      if (autoJoin !== undefined) patch.auto_join = autoJoin;
      if (role !== undefined) patch.auto_join_role = role;
      const { error } = await supabase
        .from("org_domains")
        .update(patch)
        .eq("id", domainId)
        .eq("org_id", org.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("domainUpdated"));
      void invalidateDomains();
    },
    onError: (error) => toast.error(error.message),
  });

  const removeDomain = useMutation({
    mutationFn: async (domainId: string) => {
      const { error } = await supabase
        .from("org_domains")
        .delete()
        .eq("id", domainId)
        .eq("org_id", org.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("domainRemoved"));
      void invalidateDomains();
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
      toast.success(t("roleUpdated"));
      void queryClient.invalidateQueries({ queryKey: ["org-members", org.id] });
      void queryClient.invalidateQueries({ queryKey: ["org-memberships"] });
    },
    onError: (error) => toast.error(error.message),
  });

  const setAutoApproveTasks = useMutation({
    mutationFn: async ({ userId, enabled }: { userId: string; enabled: boolean }) => {
      const { error } = await supabase
        .from("org_members")
        .update({ auto_approve_tasks: enabled })
        .eq("org_id", org.id)
        .eq("user_id", userId)
        .eq("role", "requester");
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("autoApprovalUpdated"));
      void queryClient.invalidateQueries({ queryKey: ["org-members", org.id] });
    },
    onError: (error) => toast.error(error.message),
  });

  const removeMember = useMutation({
    mutationFn: async (userId: string) => {
      // RPC (não DELETE direto): remove e registra bloqueio na mesma transação,
      // senão o auto-join por domínio recolocaria a pessoa no próximo login.
      const { error } = await supabase.rpc("remove_org_member", {
        p_org: org.id,
        p_user: userId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("memberRemoved"));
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
      toast.success(t("inviteCreated"));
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
      toast.success(t("inviteCancelled"));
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
      toast.success(t("orgDeleted"));
      await queryClient.invalidateQueries({ queryKey: ["org-memberships"] });
      navigate({ to: "/onboarding" });
    },
    onError: (error) => toast.error(error.message),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{org.slug}</p>
      </div>

      <section className="rounded-lg border bg-card p-5">
        <h2 className="text-sm font-semibold">{t("orgData")}</h2>
        <form
          className="mt-4 grid gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            saveOrg.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="settings-name">{t("nameLabel")}</Label>
            <Input
              id="settings-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
            />
          </div>
          <div className="sm:col-span-2 sm:text-right">
            <Button type="submit" disabled={saveOrg.isPending || !name.trim()}>
              {t("saveChanges")}
            </Button>
          </div>
        </form>
      </section>

      <section className="rounded-lg border bg-card p-5">
        <h2 className="text-sm font-semibold">{t("domains")}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{t("domainsHelp")}</p>

        <form
          className="mt-4 flex flex-col gap-2 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            addDomain.mutate();
          }}
        >
          <Input
            value={newDomain}
            onChange={(event) => setNewDomain(event.target.value)}
            placeholder={t("domainsPlaceholder")}
            required
            className="flex-1"
          />
          <Button type="submit" disabled={addDomain.isPending || !newDomain.trim()}>
            {t("addDomain")}
          </Button>
        </form>

        {domains.length > 0 && (
          <div className="mt-5 divide-y rounded-md border">
            {domains.map((domain) => (
              <div key={domain.id} className="space-y-3 p-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                      {domain.verified_at ? (
                        <BadgeCheck className="h-4 w-4 shrink-0 text-emerald-500" />
                      ) : (
                        <Clock className="h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                      {domain.domain}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {domain.verified_at
                        ? t("verifiedVia", { email: domain.verified_email ?? "" })
                        : domain.challenge_email
                          ? t("challengePending", { email: domain.challenge_email })
                          : t("notVerified")}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("removeDomainAria", { domain: domain.domain })}
                    onClick={() => removeDomain.mutate(domain.id)}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>

                {domain.verified_at ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <Switch
                      id={`auto-join-${domain.id}`}
                      checked={domain.auto_join}
                      onCheckedChange={(checked) =>
                        setAutoJoin.mutate({ domainId: domain.id, autoJoin: checked })
                      }
                    />
                    <Label htmlFor={`auto-join-${domain.id}`} className="text-sm font-normal">
                      {t("autoJoinLabel")}
                    </Label>
                    {domain.auto_join && (
                      <RoleSelect
                        value={domain.auto_join_role as InviteRole}
                        onChange={(role) => setAutoJoin.mutate({ domainId: domain.id, role })}
                      />
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Select
                      value={mailboxes[domain.id] ?? "postmaster"}
                      onValueChange={(mailbox) =>
                        setMailboxes((current) => ({ ...current, [domain.id]: mailbox }))
                      }
                    >
                      <SelectTrigger className="w-full sm:w-64">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ROLE_MAILBOXES.map((mailbox) => (
                          <SelectItem key={mailbox} value={mailbox}>
                            {mailbox}@{domain.domain}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={sendChallenge.isPending}
                      onClick={() => sendChallenge.mutate(domain.id)}
                    >
                      <Mail className="mr-1 h-4 w-4" /> {t("sendChallenge")}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {domains.some((domain) => domain.auto_join) && (
          <p className="mt-4 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
            {t("autoJoinWarning")}
          </p>
        )}
      </section>

      <section className="rounded-lg border bg-card">
        <div className="border-b p-5">
          <h2 className="text-sm font-semibold">{t("members")}</h2>
          <p className="text-xs text-muted-foreground">{t("membersSubtitle")}</p>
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
                    {t("since", { date: new Date(member.created_at).toLocaleDateString("pt-BR") })}
                  </p>
                </div>
                {member.role === "requester" && (
                  <div className="flex items-center gap-2 rounded-md border bg-muted/20 px-3 py-2">
                    <Switch
                      id={`auto-approve-${member.user_id}`}
                      checked={member.auto_approve_tasks}
                      disabled={setAutoApproveTasks.isPending}
                      onCheckedChange={(enabled) =>
                        setAutoApproveTasks.mutate({ userId: member.user_id, enabled })
                      }
                    />
                    <Label
                      htmlFor={`auto-approve-${member.user_id}`}
                      className="cursor-pointer text-xs font-normal"
                    >
                      {t("autoApproveTasks")}
                    </Label>
                  </div>
                )}
                <Select
                  value={member.role}
                  onValueChange={(role) =>
                    updateRole.mutate({ userId: member.user_id, role: role as OrgRole })
                  }
                >
                  <SelectTrigger className="w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="owner">{t("roleOwner")}</SelectItem>
                    <SelectItem value="admin">{t("roleAdmin")}</SelectItem>
                    <SelectItem value="member">{t("roleMember")}</SelectItem>
                    <SelectItem value="requester">{t("roleRequester")}</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("removeMemberAria", { email: member.email })}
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
        <h2 className="text-sm font-semibold">{t("invites")}</h2>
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
            placeholder={t("emailPlaceholder")}
            required
            className="flex-1"
          />
          <RoleSelect value={inviteRole} onChange={setInviteRole} />
          <Button type="submit" disabled={createEmailInvite.isPending || !inviteEmail}>
            <Mail className="mr-1 h-4 w-4" /> {t("inviteByEmail")}
          </Button>
        </form>

        {domains.length === 0 && (
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <RoleSelect value={linkRole} onChange={setLinkRole} />
            <Button
              type="button"
              variant="outline"
              onClick={() => createLinkInvite.mutate()}
              disabled={createLinkInvite.isPending}
            >
              <Link2 className="mr-1 h-4 w-4" /> {t("generateInviteLink")}
            </Button>
          </div>
        )}

        {generatedLink && (
          <div className="mt-3 rounded-md border bg-muted p-3">
            <p className="text-xs text-muted-foreground">{t("copyNow")}</p>
            <div className="mt-1 flex items-center gap-2">
              <code className="min-w-0 flex-1 break-all text-xs">{generatedLink}</code>
              <Button
                size="icon"
                variant="ghost"
                onClick={() => {
                  void navigator.clipboard.writeText(generatedLink);
                  toast.success(t("linkCopied"));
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
                    {invite.kind === "email" ? invite.email : t("inviteLink")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {invite.role} ·{" "}
                    {t("expiresOn", {
                      date: new Date(invite.expires_at).toLocaleDateString("pt-BR"),
                    })}
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => cancelInvite.mutate(invite.id)}>
                  {t("cancel")}
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      {activeRole === "owner" && (
        <section className="rounded-lg border border-destructive/40 bg-card p-5">
          <h2 className="text-sm font-semibold text-destructive">{t("dangerZone")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("dangerZoneDesc")}</p>
          <AlertDialog onOpenChange={(open) => !open && setDeleteConfirmation("")}>
            <AlertDialogTrigger asChild>
              <Button variant="destructive" className="mt-4">
                <Trash2 className="mr-1 h-4 w-4" /> {t("deleteOrg")}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("deleteConfirmTitle", { name: org.name })}</AlertDialogTitle>
                <AlertDialogDescription>
                  {t("deleteConfirmPrefix")}
                  <strong>{org.slug}</strong>
                  {t("deleteConfirmSuffix")}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <Input
                value={deleteConfirmation}
                onChange={(event) => setDeleteConfirmation(event.target.value)}
                placeholder={org.slug}
              />
              <AlertDialogFooter>
                <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                <AlertDialogAction
                  disabled={deleteConfirmation !== org.slug || deleteOrg.isPending}
                  onClick={() => deleteOrg.mutate()}
                >
                  {t("deleteForever")}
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
  const t = useT("org");
  return (
    <Select value={value} onValueChange={(role) => onChange(role as InviteRole)}>
      <SelectTrigger className="w-full sm:w-36">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="member">{t("roleMember")}</SelectItem>
        <SelectItem value="requester">{t("roleRequester")}</SelectItem>
        <SelectItem value="admin">{t("roleAdmin")}</SelectItem>
      </SelectContent>
    </Select>
  );
}
