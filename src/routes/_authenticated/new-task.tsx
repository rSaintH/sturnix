import { createFileRoute, Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { supabase } from "@/lib/supabase-browser";
import { getSigningKeyInfo, signTask, type TaskSignature } from "@/lib/signing";
import { useDeviceSigning } from "@/hooks/use-device-signing";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Slider } from "@/components/ui/slider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Upload, X, ImageIcon, FileText } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { useOrg } from "@/hooks/use-org";
import { useT } from "@/lib/i18n";
import { usePageTitle } from "@/lib/page-title";

const searchSchema = z.object({ system: z.string().optional() });

export const Route = createFileRoute("/_authenticated/new-task")({
  validateSearch: (s) => searchSchema.parse(s),
  component: NewTask,
});

const BUCKET = "task-attachments";

function NewTask() {
  const t = useT("newTask");
  usePageTitle(t("title"));
  const search = useSearch({ from: "/_authenticated/new-task" });
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { activeOrg } = useOrg();

  const [systemId, setSystemId] = useState<string>("");
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [priority, setPriority] = useState(0);
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const { data: systems } = useQuery({
    queryKey: ["systems-list", activeOrg?.id],
    enabled: !!activeOrg,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("systems")
        .select("id, name, slug, require_signed_task")
        .eq("org_id", activeOrg!.id)
        .order("name");
      if (error) throw error;
      return data;
    },
  });

  const selectedSystem = (systems ?? []).find((s) => s.id === systemId);
  const requireSigned = !!selectedSystem?.require_signed_task;

  // Estado da chave de assinatura deste dispositivo.
  const { noSupport, wouldSignUntrusted, isTrusted, status, needsStepUp } = useDeviceSigning();

  // Bloqueia se:
  // - assinaria com chave revogada/comprometida (badge ficaria vermelha) — SEMPRE; ou
  // - o sistema exige assinado e não há chave confiável (sem Ed25519 ou não registrada).
  const blockRequire = requireSigned && (noSupport || !isTrusted);
  const signBlocked = wouldSignUntrusted || blockRequire;

  useEffect(() => {
    if (!systemId && systems && systems.length > 0) {
      const matched = search.system ? systems.find((s) => s.slug === search.system) : undefined;
      setSystemId((matched ?? systems[0]).id);
    }
  }, [systems, systemId, search.system]);

  const addFiles = (list: FileList | File[]) => {
    setFiles((prev) => [...prev, ...Array.from(list)]);
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const pasted: File[] = [];
      for (const it of Array.from(items)) {
        if (it.kind === "file") {
          const f = it.getAsFile();
          if (f) {
            const ext = f.type.split("/")[1] || "png";
            const named =
              f.name && f.name !== "image.png"
                ? f
                : new File([f], `colado-${Date.now()}.${ext}`, { type: f.type });
            pasted.push(named);
          }
        }
      }
      if (pasted.length) {
        e.preventDefault();
        addFiles(pasted);
        toast.success(
          pasted.length === 1 ? t("imagePasted") : t("filesPasted", { count: pasted.length }),
        );
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [t]);

  const removeFile = (i: number) => setFiles((prev) => prev.filter((_, idx) => idx !== i));

  const create = useMutation({
    mutationFn: async () => {
      const { data: userData } = await supabase.auth.getUser();
      const user = userData.user;
      if (!user) throw new Error(t("notAuthenticated"));
      if (!systemId) throw new Error(t("selectSystem"));
      if (signBlocked) throw new Error(t("signRequiredTitle"));

      // Assina o prompt neste dispositivo (best-effort). A privada nunca sai do
      // navegador. Se não der (2º dispositivo sem 2FA, ou browser sem Ed25519), a
      // task vai sem assinatura — systems que exigem assinado a recusam no claim.
      let sig: Partial<TaskSignature> = {};
      let keyRegistered = false;
      try {
        const info = await getSigningKeyInfo();
        const { data: existing } = await supabase
          .from("user_signing_keys")
          .select("key_id")
          .eq("key_id", info.keyId)
          .maybeSingle();
        if (!existing) {
          const { error: regErr } = await supabase.from("user_signing_keys").insert({
            key_id: info.keyId,
            user_id: user.id,
            public_key: info.spkiB64,
            label: navigator.userAgent.slice(0, 80),
          });
          if (regErr) throw regErr;
          keyRegistered = true;
        }
        sig = await signTask({ org_id: activeOrg!.id, system_id: systemId, title, prompt });
      } catch (e) {
        console.warn("Workaegis: task criada sem assinatura.", e);
      }
      if (keyRegistered) toast.success(t("deviceKeyRegistered"));

      const { data: task, error } = await supabase
        .from("tasks")
        .insert({
          user_id: user.id,
          org_id: activeOrg!.id,
          system_id: systemId,
          title,
          prompt,
          priority,
          prompt_sig: sig.prompt_sig ?? null,
          signer_key_id: sig.signer_key_id ?? null,
          sig_nonce: sig.sig_nonce ?? null,
        })
        .select("id")
        .single();
      if (error) throw error;

      for (const f of files) {
        const path = `${activeOrg!.id}/${task.id}/${f.name}`;
        const { error: upErr } = await supabase.storage
          .from(BUCKET)
          .upload(path, f, { upsert: true, contentType: f.type });
        if (upErr) throw upErr;
        const { error: attErr } = await supabase.from("task_attachments").insert({
          task_id: task.id,
          user_id: user.id,
          org_id: activeOrg!.id,
          file_name: f.name,
          storage_path: path,
          mime_type: f.type,
          size_bytes: f.size,
        });
        if (attErr) throw attErr;
      }
      return task.id;
    },
    onSuccess: (id) => {
      toast.success(t("taskCreated"));
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["tasks"] });
      navigate({ to: "/task/$id", params: { id } });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <div className="mx-auto max-w-3xl">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
        className="mt-6 space-y-5"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>{t("systemLabel")}</Label>
            <Select value={systemId} onValueChange={setSystemId}>
              <SelectTrigger>
                <SelectValue placeholder={t("systemPlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                {(systems ?? []).map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{t("priorityLabel", { value: priority })}</Label>
            <Slider
              value={[priority]}
              onValueChange={(v) => setPriority(v[0])}
              min={0}
              max={10}
              step={1}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="title">{t("titleLabel")}</Label>
          <Input
            id="title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("titlePlaceholder")}
            required
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="prompt">{t("promptLabel")}</Label>
            <span className="text-xs text-muted-foreground">
              {t("charCount", { count: prompt.length })}
            </span>
          </div>
          <Textarea
            id="prompt"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={12}
            required
            className="font-mono text-sm"
            placeholder={t("promptPlaceholder")}
          />
        </div>

        <div className="space-y-1.5">
          <Label>{t("attachmentsLabel")}</Label>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
            className={`grid cursor-pointer place-items-center rounded-lg border-2 border-dashed p-6 text-sm text-muted-foreground transition-colors ${
              dragging ? "border-primary bg-primary/5" : "hover:border-primary/50"
            }`}
          >
            <Upload className="mb-2 h-6 w-6" />
            <p>{t("dropzone")}</p>
            <input
              ref={inputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => e.target.files && addFiles(e.target.files)}
            />
          </div>
          {files.length > 0 && (
            <ul className="mt-2 space-y-1.5">
              {files.map((f, i) => (
                <li
                  key={i}
                  className="flex items-center justify-between rounded-md border p-2 text-sm"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {f.type.startsWith("image/") ? (
                      <ImageIcon className="h-4 w-4 text-muted-foreground" />
                    ) : (
                      <FileText className="h-4 w-4 text-muted-foreground" />
                    )}
                    <span className="truncate">{f.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {(f.size / 1024).toFixed(1)} KB
                    </span>
                  </div>
                  <Button type="button" variant="ghost" size="icon" onClick={() => removeFile(i)}>
                    <X className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {signBlocked && (
          <div className="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-destructive">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="space-y-1 text-sm">
              <p className="font-medium">
                {wouldSignUntrusted ? t("signUntrustedTitle") : t("signRequiredTitle")}
              </p>
              <p className="text-destructive/90">
                {wouldSignUntrusted
                  ? t("signUntrusted")
                  : noSupport
                    ? t("signNoSupport")
                    : needsStepUp
                      ? t("signNeeds2fa")
                      : t("signNotRegistered")}
              </p>
              {!noSupport && (
                <Link
                  to="/security"
                  className="inline-block font-medium underline underline-offset-2"
                >
                  {needsStepUp ? t("signEnable2fa") : t("signGoToSecurity")}
                </Link>
              )}
            </div>
          </div>
        )}

        {/* Não-bloqueante: system não exige assinatura, mas a task sairá SEM
            assinar porque registrar a chave deste dispositivo exige 2FA. */}
        {!signBlocked && needsStepUp && (
          <div className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-amber-700 dark:text-amber-400">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="space-y-1 text-sm">
              <p className="font-medium">{t("signUnsignedTitle")}</p>
              <p className="opacity-90">{t("signUnsigned")}</p>
              <Link
                to="/security"
                className="inline-block font-medium underline underline-offset-2"
              >
                {t("signEnable2fa")}
              </Link>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => navigate({ to: "/dashboard" })}>
            {t("cancel")}
          </Button>
          <Button type="submit" disabled={create.isPending || signBlocked}>
            {create.isPending ? t("creating") : t("submit")}
          </Button>
        </div>
      </form>
    </div>
  );
}
