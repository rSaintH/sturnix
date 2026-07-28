import { useEffect, useState } from "react";
import { FileText, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

function AttachmentThumbnail({ file }: { file: File }) {
  const [previewUrl, setPreviewUrl] = useState<string>();

  useEffect(() => {
    if (!file.type.startsWith("image/")) return;

    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  if (!previewUrl) {
    return (
      <div className="grid h-full place-items-center bg-muted text-muted-foreground">
        <FileText className="h-5 w-5" />
      </div>
    );
  }

  return <img src={previewUrl} alt={file.name} className="h-full w-full object-cover" />;
}

export function TaskPromptField({
  id,
  value,
  onChange,
  files,
  onRemoveFile,
  rows,
  className,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  files: File[];
  onRemoveFile: (index: number) => void;
  rows: number;
  className?: string;
}) {
  const t = useT("newTask");

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor={id}>{t("promptLabel")}</Label>
        <span className="text-xs text-muted-foreground">
          {t("charCount", { count: value.length })}
        </span>
      </div>
      <div className="overflow-hidden rounded-md border border-input bg-transparent shadow-sm focus-within:ring-1 focus-within:ring-ring">
        {files.length > 0 && (
          <ul
            className="flex flex-nowrap gap-2 overflow-x-auto border-b border-border/70 p-2"
            aria-label={t("selectedAttachments")}
          >
            {files.map((file, index) => (
              <li
                key={`${file.name}-${file.size}-${file.lastModified}-${index}`}
                className="relative h-14 w-14 shrink-0 overflow-hidden rounded-md bg-muted ring-1 ring-inset ring-border"
                title={file.name}
              >
                <AttachmentThumbnail file={file} />
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  className="absolute right-1 top-1 h-6 w-6 rounded-full bg-background/90 shadow-sm hover:bg-background"
                  onClick={() => onRemoveFile(index)}
                  aria-label={t("removeAttachment", { name: file.name })}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <Textarea
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          rows={rows}
          required
          className={cn(
            "rounded-none border-0 font-mono text-sm shadow-none focus-visible:ring-0",
            className,
          )}
          placeholder={t("promptPlaceholder")}
        />
      </div>
    </div>
  );
}
