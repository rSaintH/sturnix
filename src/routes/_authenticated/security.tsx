import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Building2, KeyRound, RefreshCw, ShieldCheck, ShieldOff, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase-browser";
import { getSigningKeyInfo, resetSigningKey } from "@/lib/signing";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { ApiKeysPanel } from "@/components/api-keys-panel";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useOrg, type TrustedKeysSyncMode } from "@/hooks/use-org";
import { useT } from "@/lib/i18n";
import { usePageTitle } from "@/lib/page-title";

export const Route = createFileRoute("/_authenticated/security")({
  component: SecurityPage,
});

function SecurityPage() {
  const t = useT("security");
  usePageTitle(t("title"));
  const { activeRole } = useOrg();

  if (activeRole === "requester") {
    return (
      <div className="max-w-4xl">
        <MfaSection />
      </div>
    );
  }

  return <DeveloperSecurityPage />;
}

function DeveloperSecurityPage() {
  const t = useT("security");
  const qc = useQueryClient();

  const device = useQuery({
    queryKey: ["device-signing-key"],
    queryFn: () => getSigningKeyInfo(),
  });

  const keys = useQuery({
    queryKey: ["my-signing-keys"],
    queryFn: async () => {
      const { data: u } = await supabase.auth.getUser();
      const { data, error } = await supabase
        .from("user_signing_keys")
        .select("key_id, label, created_at")
        .eq("user_id", u.user!.id)
        .is("revoked_at", null)
        .order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });

  const register = useMutation({
    mutationFn: async () => {
      const { data: u } = await supabase.auth.getUser();
      const info = device.data!;
      const { error } = await supabase.from("user_signing_keys").insert({
        key_id: info.keyId,
        user_id: u.user!.id,
        public_key: info.spkiB64,
        label: navigator.userAgent.slice(0, 80),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("registerOk"));
      qc.invalidateQueries({ queryKey: ["my-signing-keys"] });
      qc.invalidateQueries({ queryKey: ["device-key-registered"] });
    },
    onError: () => toast.error(t("registered2fa")),
  });

  // Gera um par NOVO neste navegador (a chave atual foi revogada/comprometida).
  const resetKey = useMutation({
    mutationFn: () => resetSigningKey(),
    onSuccess: () => {
      toast.success(t("deviceKeyReset"));
      qc.invalidateQueries({ queryKey: ["device-signing-key"] });
      qc.invalidateQueries({ queryKey: ["device-key-registered"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const revoke = useMutation({
    mutationFn: async (keyId: string) => {
      const { data, error } = await supabase
        .from("user_signing_keys")
        .update({ revoked_at: new Date().toISOString() })
        .eq("key_id", keyId)
        .select("key_id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("aal");
    },
    onSuccess: () => {
      toast.success(t("revoked"));
      qc.invalidateQueries({ queryKey: ["my-signing-keys"] });
    },
    onError: () => toast.error(t("revokeNeeds2fa")),
  });

  const isRegistered =
    !!device.data && (keys.data ?? []).some((k) => k.key_id === device.data!.keyId);

  return (
    <Tabs defaultValue="api" className="max-w-4xl">
      <TabsList>
        <TabsTrigger value="api">{t("tabApiKeys")}</TabsTrigger>
        <TabsTrigger value="signing">{t("tabSigning")}</TabsTrigger>
      </TabsList>

      {/* Chaves de API (queue key dos agentes) */}
      <TabsContent value="api" className="mt-4">
        <ApiKeysPanel />
      </TabsContent>

      {/* Assinatura de prompt + 2FA */}
      <TabsContent value="signing" className="mt-4 space-y-6">
        {/* Chaves de assinatura */}
        <section className="space-y-4 rounded-lg border bg-card p-5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold">{t("keysHeading")}</h2>
          </div>
          <p className="text-xs text-muted-foreground">{t("keysIntro")}</p>

          <div className="rounded-lg border p-3">
            <p className="text-sm font-medium">{t("deviceKey")}</p>
            {device.isLoading ? (
              <Skeleton className="mt-2 h-4 w-48" />
            ) : (
              <>
                <p className="mt-1 font-mono text-xs text-muted-foreground">
                  {t("keyId")}: {device.data?.keyId}
                </p>
                <div className="mt-2 flex items-center gap-2">
                  {isRegistered ? (
                    <span className="flex items-center gap-1 text-xs font-medium text-status-completed">
                      <ShieldCheck className="h-3.5 w-3.5" /> {t("registered")}
                    </span>
                  ) : (
                    <>
                      <span className="text-xs text-muted-foreground">{t("notRegistered")}</span>
                      <Button
                        size="sm"
                        onClick={() => register.mutate()}
                        disabled={register.isPending}
                      >
                        {t("register")}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => resetKey.mutate()}
                        disabled={resetKey.isPending}
                      >
                        {t("newDeviceKey")}
                      </Button>
                    </>
                  )}
                </div>
                {!isRegistered && (
                  <p className="mt-2 text-xs text-muted-foreground">{t("newDeviceKeyHint")}</p>
                )}
              </>
            )}
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-muted-foreground">{t("yourKeys")}</p>
            {keys.isLoading ? (
              <Skeleton className="h-16 rounded-lg" />
            ) : (keys.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noKeys")}</p>
            ) : (
              <ul className="divide-y rounded-lg border">
                {(keys.data ?? []).map((k) => (
                  <li
                    key={k.key_id}
                    className="flex items-center justify-between gap-3 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs">{k.key_id}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {k.label || "—"}
                        {k.key_id === device.data?.keyId && ` · ${t("thisDevice")}`}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => revoke.mutate(k.key_id)}
                      disabled={revoke.isPending}
                    >
                      <Trash2 className="mr-1 h-3.5 w-3.5" /> {t("revoke")}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <OrgKeysSection />

        <MfaSection />
      </TabsContent>
    </Tabs>
  );
}

// Chaves de assinatura de toda a org — só admin/owner. Lê via RPC SECURITY
// DEFINER org_signing_keys (valida is_org_admin no servidor).
function OrgKeysSection() {
  const t = useT("security");
  const qc = useQueryClient();
  const { activeOrg, activeRole } = useOrg();
  const isAdmin = activeRole === "admin" || activeRole === "owner";
  const syncMode = activeOrg?.trusted_keys_sync_mode ?? "pull_request";

  const orgKeys = useQuery({
    queryKey: ["org-signing-keys", activeOrg?.id],
    enabled: !!activeOrg && isAdmin,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("org_signing_keys", { p_org: activeOrg!.id });
      if (error) throw error;
      return data ?? [];
    },
  });

  const syncTrustedKeys = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("github-app", {
        body: { action: "sync_trusted_keys", org_id: activeOrg!.id },
      });
      if (error) {
        const response = (error as { context?: Response }).context;
        const payload = response
          ? await response
              .clone()
              .json()
              .catch(() => null)
          : null;
        throw new Error(
          typeof payload?.error === "string" ? payload.error : error.message || "unknown_error",
        );
      }
      return data as {
        mode?: TrustedKeysSyncMode;
        updated?: { repo: string; branch: string; commit_sha: string; url: string | null }[];
        pull_requests?: { repo: string; branch: string; url: string }[];
        skipped?: { repo: string; reason: string }[];
      };
    },
    onSuccess: (data) => {
      const updated = data.updated ?? [];
      const pullRequests = data.pull_requests ?? [];
      const skipped = data.skipped ?? [];
      const failures = skipped.filter((entry) => entry.reason !== "up_to_date");
      const detail = [
        ...updated.map(
          (entry) => `${entry.repo} → ${entry.branch} (${entry.commit_sha.slice(0, 7)})`,
        ),
        ...pullRequests.map((entry) => `${entry.repo} → ${entry.url}`),
        ...failures.map((entry) => `${entry.repo}: ${entry.reason}`),
      ].join("\n");
      if (updated.length > 0) {
        const notify = failures.length ? toast.warning : toast.success;
        notify(t("orgKeysSyncDirectOk", { count: updated.length }), { description: detail });
        return;
      }
      if (pullRequests.length > 0) {
        const notify = failures.length ? toast.warning : toast.success;
        notify(t("orgKeysSyncPrOk", { count: pullRequests.length }), { description: detail });
        return;
      }
      if (skipped.length > 0 && failures.length === 0) {
        toast.success(t("orgKeysSyncAlready"));
        return;
      }
      toast.error(t("orgKeysSyncNone"), {
        description: detail || t("orgKeysDistrustPrNoRepos"),
      });
    },
    onError: (error) => {
      const code = (error as Error).message;
      if (code === "aal2_required") {
        toast.error(t("orgKeysSyncNeeds2fa"));
        return;
      }
      if (code === "forbidden") {
        toast.error(t("orgKeysSyncForbidden"));
        return;
      }
      toast.error(t("orgKeysSyncErr"), { description: code });
    },
  });

  const setSyncMode = useMutation({
    mutationFn: async (mode: TrustedKeysSyncMode) => {
      const { error } = await supabase.rpc("set_org_trusted_keys_sync_mode", {
        p_org: activeOrg!.id,
        p_mode: mode,
      });
      if (error) throw new Error(error.message);
      return mode;
    },
    onSuccess: async (mode) => {
      await qc.invalidateQueries({ queryKey: ["org-memberships"] });
      toast.success(mode === "direct" ? t("orgKeysModeDirectSaved") : t("orgKeysModePrSaved"));
    },
    onError: (error) => {
      const code = (error as Error).message;
      if (code.includes("aal2_required")) {
        toast.error(t("orgKeysModeNeeds2fa"));
        return;
      }
      if (code.includes("forbidden")) {
        toast.error(t("orgKeysSyncForbidden"));
        return;
      }
      toast.error(t("orgKeysModeSaveErr"), { description: code });
    },
  });

  // Marcar comprometida: RPC valida is_org_admin + AAL2 no servidor. Sem AAL2 a
  // RPC falha e orientamos o admin a verificar o 2FA na seção abaixo.
  const markCompromised = useMutation({
    mutationFn: async (keyId: string) => {
      const { error } = await supabase.rpc("mark_signing_key_compromised", {
        p_org: activeOrg!.id,
        p_key_id: keyId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("orgKeysMarkedOk"));
      qc.invalidateQueries({ queryKey: ["org-signing-keys", activeOrg?.id] });
    },
    onError: () => toast.error(t("orgKeysMarkNeeds2fa")),
  });

  // Auto-PR de distrust: a edge function github-app cria branch + PR em cada
  // repo da org que tem sturnix.trusted-keys.json (precisa contents:write +
  // pull_requests:write no GitHub App).
  const distrustPr = useMutation({
    mutationFn: async (keyId: string) => {
      const { data, error } = await supabase.functions.invoke("github-app", {
        body: { action: "distrust_pr", org_id: activeOrg!.id, key_id: keyId },
      });
      if (error) throw error;
      return data as {
        pull_requests?: { repo: string; url: string }[];
        skipped?: { repo: string; reason: string }[];
      };
    },
    onSuccess: (data) => {
      const prs = data.pull_requests ?? [];
      const skipped = data.skipped ?? [];
      void qc.invalidateQueries({ queryKey: ["org-signing-keys", activeOrg?.id] });
      if (prs.length > 0) {
        toast.success(t("orgKeysDistrustPrOk", { count: prs.length }));
        return;
      }
      // Sem PR: mostra o motivo por repo para diagnóstico (já distrusted, sem
      // arquivo, sem permissão, repo não registrado como system, etc.).
      const detail = skipped.length
        ? skipped.map((s) => `${s.repo}: ${s.reason}`).join("\n")
        : t("orgKeysDistrustPrNoRepos");
      toast.message(t("orgKeysDistrustPrNone"), { description: detail });
    },
    onError: () => toast.error(t("orgKeysDistrustPrErr")),
  });

  if (!isAdmin) return null;

  return (
    <section className="space-y-4 rounded-lg border bg-card p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Building2 className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold">{t("orgKeysHeading")}</h2>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => syncTrustedKeys.mutate()}
          disabled={syncTrustedKeys.isPending || setSyncMode.isPending || orgKeys.isLoading}
        >
          <RefreshCw
            className={`mr-1 h-3.5 w-3.5 ${syncTrustedKeys.isPending ? "animate-spin" : ""}`}
          />
          {t("orgKeysSync")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("orgKeysIntro")}</p>

      <div className="flex flex-col gap-3 rounded-md border bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-medium">{t("orgKeysModeLabel")}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {syncMode === "direct" ? t("orgKeysModeDirectHint") : t("orgKeysModePrHint")}
          </p>
        </div>
        <Select
          value={syncMode}
          onValueChange={(value) => setSyncMode.mutate(value as TrustedKeysSyncMode)}
          disabled={setSyncMode.isPending || syncTrustedKeys.isPending}
        >
          <SelectTrigger
            className="w-full shrink-0 bg-background sm:w-56"
            aria-label={t("orgKeysModeLabel")}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="pull_request">{t("orgKeysModePr")}</SelectItem>
            <SelectItem value="direct">{t("orgKeysModeDirect")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {orgKeys.isLoading ? (
        <Skeleton className="h-16 rounded-lg" />
      ) : (orgKeys.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("orgKeysEmpty")}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {(orgKeys.data ?? []).map((k) => (
            <li key={k.key_id} className="flex items-center justify-between gap-3 px-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm">{k.email}</p>
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {k.key_id}
                  {k.label ? ` · ${k.label}` : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {k.compromised_at ? (
                  <>
                    <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-xs font-medium text-destructive">
                      {t("orgKeysStatusCompromised")}
                    </span>
                    {k.distrust_pr_opened_at ? (
                      <span className="text-xs text-muted-foreground">
                        {t("orgKeysDistrustPrDone")}
                      </span>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => distrustPr.mutate(k.key_id)}
                        disabled={distrustPr.isPending}
                      >
                        {t("orgKeysDistrustPr")}
                      </Button>
                    )}
                  </>
                ) : k.revoked_at ? (
                  <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-xs text-destructive">
                    {t("orgKeysStatusRevoked")}
                  </span>
                ) : (
                  <>
                    <span className="rounded bg-status-completed/15 px-1.5 py-0.5 text-xs text-status-completed">
                      {t("orgKeysStatusActive")}
                    </span>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="ghost" size="sm" className="text-destructive">
                          <ShieldOff className="mr-1 h-3.5 w-3.5" /> {t("orgKeysMark")}
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>{t("orgKeysMarkTitle")}</AlertDialogTitle>
                          <AlertDialogDescription>{t("orgKeysMarkDesc")}</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() => markCompromised.mutate(k.key_id)}
                            disabled={markCompromised.isPending}
                          >
                            {t("orgKeysMarkConfirm")}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MfaSection() {
  const t = useT("security");
  const qc = useQueryClient();
  const [enroll, setEnroll] = useState<{ factorId: string; qr: string; secret: string } | null>(
    null,
  );
  const [code, setCode] = useState("");

  const state = useQuery({
    queryKey: ["mfa-state"],
    queryFn: async () => {
      const { data: factors } = await supabase.auth.mfa.listFactors();
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      const totp = (factors?.totp ?? []).find((f) => f.status === "verified");
      return { totp: totp ?? null, level: aal?.currentLevel ?? "aal1" };
    },
  });

  const startEnroll = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp" });
      if (error) throw error;
      return data;
    },
    onSuccess: (d) => setEnroll({ factorId: d.id, qr: d.totp.qr_code, secret: d.totp.secret }),
    onError: (e) => toast.error((e as Error).message),
  });

  const verify = useMutation({
    mutationFn: async () => {
      const factorId = enroll?.factorId ?? state.data?.totp?.id;
      if (!factorId) throw new Error("no factor");
      const { data: ch, error: ce } = await supabase.auth.mfa.challenge({ factorId });
      if (ce) throw ce;
      const { error } = await supabase.auth.mfa.verify({
        factorId,
        challengeId: ch.id,
        code: code.trim(),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(enroll ? t("mfaEnrolledOk") : t("mfaVerifiedOk"));
      setEnroll(null);
      setCode("");
      qc.invalidateQueries({ queryKey: ["mfa-state"] });
      qc.invalidateQueries({ queryKey: ["session-aal"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const unenroll = useMutation({
    mutationFn: async () => {
      const factorId = state.data?.totp?.id;
      if (!factorId) return;
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("mfaRemovedOk"));
      qc.invalidateQueries({ queryKey: ["mfa-state"] });
      qc.invalidateQueries({ queryKey: ["session-aal"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const hasFactor = !!state.data?.totp;
  const isAal2 = state.data?.level === "aal2";

  return (
    <section className="space-y-4 rounded-lg border bg-card p-5">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">{t("mfaHeading")}</h2>
      </div>
      <p className="text-xs text-muted-foreground">{t("mfaIntro")}</p>

      {state.isLoading ? (
        <Skeleton className="h-10 rounded-lg" />
      ) : (
        <>
          <p className="text-xs">
            {t("mfaLevel")}: <span className="font-medium">{state.data?.level}</span>
            {" — "}
            {hasFactor ? (isAal2 ? t("mfaVerified") : t("mfaNeeded")) : t("mfaNeeded")}
          </p>

          {/* Fluxo de enrollment */}
          {enroll ? (
            <div className="space-y-3 rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">{t("mfaScan")}</p>
              <img src={enroll.qr} alt="TOTP QR" className="h-40 w-40" />
              <p className="font-mono text-xs break-all text-muted-foreground">{enroll.secret}</p>
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Label htmlFor="mfa-code">{t("mfaCode")}</Label>
                  <Input
                    id="mfa-code"
                    inputMode="numeric"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </div>
                <Button onClick={() => verify.mutate()} disabled={verify.isPending}>
                  {t("mfaVerify")}
                </Button>
                <Button variant="ghost" onClick={() => setEnroll(null)}>
                  {t("cancel")}
                </Button>
              </div>
            </div>
          ) : !hasFactor ? (
            <Button onClick={() => startEnroll.mutate()} disabled={startEnroll.isPending}>
              {t("mfaEnroll")}
            </Button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {!isAal2 && (
                <div className="flex items-end gap-2">
                  <div>
                    <Label htmlFor="mfa-stepup">{t("mfaCode")}</Label>
                    <Input
                      id="mfa-stepup"
                      inputMode="numeric"
                      className="w-32"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                    />
                  </div>
                  <Button onClick={() => verify.mutate()} disabled={verify.isPending}>
                    {t("mfaStepUp")}
                  </Button>
                </div>
              )}
              <Button
                variant="outline"
                onClick={() => unenroll.mutate()}
                disabled={unenroll.isPending}
              >
                {t("mfaUnenroll")}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
