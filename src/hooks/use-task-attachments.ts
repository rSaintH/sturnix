import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";

const MAX_TASK_ATTACHMENTS = 10;

export function useTaskAttachments() {
  const t = useT("newTask");
  const [files, setFiles] = useState<File[]>([]);
  const filesRef = useRef<File[]>([]);

  const replaceFiles = useCallback((next: File[]) => {
    filesRef.current = next;
    setFiles(next);
  }, []);

  const addFiles = useCallback(
    (list: FileList | File[], pasted = false) => {
      const incoming = Array.from(list);
      const available = MAX_TASK_ATTACHMENTS - filesRef.current.length;

      if (available <= 0) {
        toast.error(t("attachmentLimit", { count: MAX_TASK_ATTACHMENTS }));
        return;
      }

      const accepted = incoming.slice(0, available);
      replaceFiles([...filesRef.current, ...accepted]);

      if (incoming.length > available) {
        toast.warning(t("attachmentLimit", { count: MAX_TASK_ATTACHMENTS }));
      } else if (pasted) {
        toast.success(
          accepted.length === 1 ? t("imagePasted") : t("filesPasted", { count: accepted.length }),
        );
      }
    },
    [replaceFiles, t],
  );

  const removeFile = useCallback(
    (index: number) => {
      replaceFiles(filesRef.current.filter((_, currentIndex) => currentIndex !== index));
    },
    [replaceFiles],
  );

  const clearFiles = useCallback(() => replaceFiles([]), [replaceFiles]);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;

      const pasted = Array.from(items).flatMap((item, index) => {
        if (item.kind !== "file") return [];
        const file = item.getAsFile();
        if (!file) return [];

        const extension = file.type.split("/")[1] || "png";
        const namedFile =
          file.name && file.name !== "image.png"
            ? file
            : new File([file], `colado-${Date.now()}-${index + 1}.${extension}`, {
                type: file.type,
              });
        return [namedFile];
      });

      if (pasted.length > 0) {
        event.preventDefault();
        addFiles(pasted, true);
      }
    };

    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [addFiles]);

  return { files, addFiles, removeFile, clearFiles };
}
