import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Upload, X, ImageIcon, FileText, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase-browser";
import { getSigningKeyInfo, signTask, type TaskSignature } from "@/lib/signing";
import { useDeviceSigning } from "@/hooks/use-device-signing";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Slider } from "@/components/ui/slider";
import { useOrg } from "@/hooks/use-org";
import { useT } from "@/lib/i18n";

const BUCKET = "task-attachments";

// Painel acoplado (docked) de nova task usado na página de um sistema. Reflowa
// o layout (não é modal). Reusa a assinatura (signTask) e o bloqueio do item 1.
// Ao criar não navega: a lista atualiza via realtime e a aba atual não muda.
export function TaskComposerPanel({
  system,
  onClose,
}: {
  system: { id: string; slug: string; name: string; require_signed_task: boolean };
  onClose: () => void;
}) {
  const t = useT("newTask");
  const { activeOrg } = useOrg();
  const qc = useQueryClient();

  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [priority, setPriority] = useState(0);
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const addFiles = (list: FileList | File[]) => setFiles((prev) => [...prev, ...Array.from(list)]);
  const removeFile = (i: number) => setFiles((prev) => prev.filter((_, idx) => idx !== i));

  // Estado da chave de assinatura deste dispositivo.
  const { noSupport, wouldSignUntrusted, isTrusted, needsStepUp } = useDeviceSigning();
  const blockRequire = system.require_signed_task && (noSupport || !isTrusted);
  const signBlocked = wouldSignUntrusted || blockRequire;

  const create = useMutation({
    mutationFn: async () => {
      const { data: userData } = await supabase.auth.getUser();
      const user = userData.user;
      if (!user) throw new Error(t("notAuthenticated"));
      if (signBlocked) throw new Error(t("signRequiredTitle"));

      // Assina o prompt neste dispositivo (best-effort). A privada nunca sai do
      // navegador. Se não der, a task vai sem assinatura (systems que exigem
      // assinado recusam no claim).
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
        sig = await signTask({ org_id: activeOrg!.id, system_id: system.id, title, prompt });
      } catch (e) {
        console.warn("Workaegis: task criada sem assinatura.", e);
      }
      if (keyRegistered) toast.success(t("deviceKeyRegistered"));

      const { data: task, error } = await supabase
        .from("tasks")
        .insert({
          user_id: user.id,
          org_id: activeOrg!.id,
          system_id: system.id,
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
    onSuccess: () => {
      toast.success(t("taskCreated"));
      // Sem navegar: a lista atualiza via realtime. Não mexe na aba/filtro.
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["tasks"] });
      setTitle("");
      setPrompt("");
      setPriority(0);
      setFiles([]);
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <aside className="flex flex-col rounded-lg border bg-card duration-300 ease-out animate-in fade-in slide-in-from-right-16 xl:-mr-6 xl:rounded-r-none xl:border-r-0">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h2 className="text-sm font-semibold">{t("title")}</h2>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("cancel")}>
          <X className="h-4 w-4" />
        </Button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
        className="space-y-4 p-4"
      >
        <div className="space-y-1.5">
          <Label htmlFor="composer-title">{t("titleLabel")}</Label>
          <Input
            id="composer-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("titlePlaceholder")}
            required
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="composer-prompt">{t("promptLabel")}</Label>
            <span className="text-xs text-muted-foreground">
              {t("charCount", { count: prompt.length })}
            </span>
          </div>
          <Textarea
            id="composer-prompt"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={10}
            required
            className="font-mono text-sm"
            placeholder={t("promptPlaceholder")}
          />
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
            className={`grid cursor-pointer place-items-center rounded-lg border-2 border-dashed p-4 text-xs text-muted-foreground transition-colors ${
              dragging ? "border-primary bg-primary/5" : "hover:border-primary/50"
            }`}
          >
            <Upload className="mb-1.5 h-5 w-5" />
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
          <div className="flex items-start gap-2.5 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-destructive">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-1 text-xs">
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

        {!signBlocked && needsStepUp && (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-amber-700 dark:text-amber-400">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-1 text-xs">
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

        <Button type="submit" className="w-full" disabled={create.isPending || signBlocked}>
          {create.isPending ? t("creating") : t("submit")}
        </Button>
      </form>
    </aside>
  );
}
