"use client";

import { Card } from "@/components/ui/card";
import { inspectPdf } from "@/features/pdf-editor/utils/pdfProcessing";
import { PLAN_LIMITS } from "@/features/subscription/config/plans";
import { useEditorStore } from "@/features/pdf-editor/store/editorStore";
import { cn } from "@/lib/utils";
import { File as FileIcon, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback } from "react";
import { useDropzone } from "react-dropzone";
import { toast } from "sonner";

export function Dropzone() {
  const { setFile } = useEditorStore();
  const t = useTranslations("Dropzone");

  const onDrop = useCallback(
    async (acceptedFiles: File[]) => {
      const file = acceptedFiles[0];
      if (!file) return;

      if (file.type !== "application/pdf") {
        toast.error(t("errorType"));
        return;
      }

      try {
        const buffer = await file.arrayBuffer();
        const inspection = await inspectPdf(buffer);
        if (inspection.error) {
          toast.error(t(inspection.error === "protected" ? "errorProtected" : "errorInvalid"));
          return;
        }
        setFile(file, buffer, inspection.isSigned);
        toast.success(t("successUpload"));
      } catch {
        toast.error(t("errorRead"));
      }
    },
    [setFile, t]
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    maxSize: PLAN_LIMITS.free.maxFileSize,
    onDropRejected: (rejections) => {
      const tooLarge = rejections[0]?.errors.some((e) => e.code === "file-too-large");
      toast.error(t(tooLarge ? "errorSize" : "errorType"));
    },
    accept: { "application/pdf": [".pdf"] },
    multiple: false,
  });

  return (
    <Card
      {...getRootProps()}
      className={cn(
        "flex w-full max-w-md flex-col items-center justify-center gap-4 p-10 text-center transition-colors cursor-pointer border-2 border-dashed",
        isDragActive ? "border-primary bg-primary/5" : "border-border hover:bg-muted"
      )}
    >
      <input {...getInputProps()} />
      <div className="rounded-full bg-muted p-4">
        {isDragActive ? (
          <FileIcon className="h-8 w-8 text-primary animate-bounce" />
        ) : (
          <Upload className="h-8 w-8 text-slate-400" />
        )}
      </div>
      <div>
        <p className="text-lg font-medium text-foreground">
          {isDragActive ? t("dragActive") : t("dragInactive")}
        </p>
        <p className="text-sm text-muted-foreground mt-1">{t("maxSize")}</p>
      </div>
    </Card>
  );
}
