import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase-browser";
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

const searchSchema = z.object({ system: z.string().optional() });

export const Route = createFileRoute("/_authenticated/new-task")({
  validateSearch: (s) => searchSchema.parse(s),
  component: NewTask,
});

const BUCKET = "task-attachments";

function NewTask() {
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
        .select("id, name, slug")
        .eq("org_id", activeOrg!.id)
        .order("name");
      if (error) throw error;
      return data;
    },
  });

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
        toast.success(pasted.length === 1 ? "Imagem colada" : `${pasted.length} arquivos colados`);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  const removeFile = (i: number) => setFiles((prev) => prev.filter((_, idx) => idx !== i));

  const create = useMutation({
    mutationFn: async () => {
      const { data: userData } = await supabase.auth.getUser();
      const user = userData.user;
      if (!user) throw new Error("Não autenticado");
      if (!systemId) throw new Error("Selecione um sistema");
      const { data: task, error } = await supabase
        .from("tasks")
        .insert({
          user_id: user.id,
          org_id: activeOrg!.id,
          system_id: systemId,
          title,
          prompt,
          priority,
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
      toast.success("Tarefa criada");
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["tasks"] });
      navigate({ to: "/task/$id", params: { id } });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-semibold tracking-tight">Nova tarefa</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Descreva a tarefa que o agente vai executar. Anexe imagens ou arquivos se ajudar.
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
        className="mt-6 space-y-5"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Sistema</Label>
            <Select value={systemId} onValueChange={setSystemId}>
              <SelectTrigger>
                <SelectValue placeholder="Escolha um sistema" />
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
            <Label>Prioridade: {priority}</Label>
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
          <Label htmlFor="title">Título</Label>
          <Input
            id="title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex.: Adicionar validação no formulário de clientes"
            required
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="prompt">Prompt</Label>
            <span className="text-xs text-muted-foreground">{prompt.length} caracteres</span>
          </div>
          <Textarea
            id="prompt"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={12}
            required
            className="font-mono text-sm"
            placeholder="Descreva em detalhes o que o agente deve fazer…"
          />
        </div>

        <div className="space-y-1.5">
          <Label>Anexos</Label>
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
            <p>Arraste, cole (Ctrl+V) ou clique para selecionar</p>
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

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => navigate({ to: "/dashboard" })}>
            Cancelar
          </Button>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? "Criando…" : "Criar tarefa"}
          </Button>
        </div>
      </form>
    </div>
  );
}
