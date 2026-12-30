"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useEditorStore } from "@/features/pdf-editor/store/editorStore";
import { organizePdf, type PageItem } from "@/features/pdf-editor/utils/organizePdf";
import { inspectPdf } from "@/features/pdf-editor/utils/pdfProcessing";
import { PLAN_LIMITS } from "@/features/subscription/config/plans";
import { ArrowDown, ArrowUp, FilePlus2, Files, Loader2, RotateCw, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { Document, Thumbnail } from "react-pdf";
import { toast } from "sonner";

interface Source {
  buffer: ArrayBuffer;
  signed: boolean;
}

function SourceThumbnail({ source, item }: { source: Source; item: PageItem }) {
  // react-pdf detaches the buffer it receives, so each preview gets its own copy.
  const file = useMemo(() => source.buffer.slice(0), [source]);
  return (
    <Document file={file} loading={<Loader2 className="h-4 w-4 animate-spin" />}>
      <div className="border bg-white shadow-sm" style={{ transform: `rotate(${item.turn}deg)` }}>
        <Thumbnail pageIndex={item.page} width={56} onItemClick={() => undefined} />
      </div>
    </Document>
  );
}

export function PagesDialog() {
  const t = useTranslations("PagesDialog");
  const [open, setOpen] = useState(false);
  const [sources, setSources] = useState<Source[]>([]);
  const [pages, setPages] = useState<PageItem[]>([]);
  const [busy, setBusy] = useState(false);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    const { fileBuffer, numPages, isDigitallySigned } = useEditorStore.getState();
    if (!next || !fileBuffer) return;
    setSources([{ buffer: fileBuffer, signed: isDigitallySigned }]);
    setPages(
      Array.from({ length: numPages }, (_, page) => ({
        key: `0-${page}`,
        source: 0,
        page,
        turn: 0,
      }))
    );
  };

  const addFiles = async (files: FileList | null) => {
    if (!files) return;
    setBusy(true);
    const nextSources = [...sources];
    const nextPages = [...pages];
    for (const file of Array.from(files)) {
      const buffer = await file.arrayBuffer();
      const inspection = await inspectPdf(buffer);
      if (inspection.error) {
        toast.error(t("badFile", { name: file.name }));
        continue;
      }
      const { PDFDocument } = await import("pdf-lib");
      const count = (await PDFDocument.load(buffer.slice(0))).getPageCount();
      const source = nextSources.push({ buffer, signed: inspection.isSigned }) - 1;
      for (let page = 0; page < count; page++) {
        nextPages.push({ key: `${source}-${page}`, source, page, turn: 0 });
      }
    }
    setSources(nextSources);
    setPages(nextPages);
    setBusy(false);
  };

  const move = (index: number, delta: number) => {
    const next = [...pages];
    [next[index], next[index + delta]] = [next[index + delta], next[index]];
    setPages(next);
  };

  const apply = async () => {
    setBusy(true);
    try {
      const bytes = await organizePdf(
        sources.map((s) => s.buffer),
        pages
      );
      if (bytes.length > PLAN_LIMITS.free.maxFileSize) {
        toast.error(t("tooLarge"));
        return;
      }
      const { signatures, replaceDocument } = useEditorStore.getState();
      // Items follow their page. On a page the user turns, they would end up misplaced: drop them.
      const moved = signatures.flatMap((sig) => {
        const index = pages.findIndex((p) => p.source === 0 && p.page === sig.page - 1);
        return index < 0 || pages[index].turn ? [] : [{ ...sig, page: index + 1 }];
      });
      if (moved.length < signatures.length) toast.message(t("itemsRemoved"));
      replaceDocument(
        bytes.buffer as ArrayBuffer,
        moved,
        pages.some((p) => sources[p.source].signed)
      );
      setOpen(false);
    } catch {
      toast.error(t("error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" className="cursor-pointer gap-2">
          <Files className="h-4 w-4" />
          {t("trigger")}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <ol className="max-h-[50vh] space-y-2 overflow-y-auto">
          {pages.map((item, index) => (
            <li key={item.key} className="flex items-center gap-3 rounded-lg border p-2">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden">
                <SourceThumbnail source={sources[item.source]} item={item} />
              </div>
              <span className="flex-1 text-sm">{t("page", { n: index + 1 })}</span>
              <Button
                size="icon"
                variant="ghost"
                aria-label={t("up")}
                disabled={index === 0}
                onClick={() => move(index, -1)}
              >
                <ArrowUp className="h-4 w-4" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={t("down")}
                disabled={index === pages.length - 1}
                onClick={() => move(index, 1)}
              >
                <ArrowDown className="h-4 w-4" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={t("rotate")}
                onClick={() =>
                  setPages(
                    pages.map((p, i) => (i === index ? { ...p, turn: (p.turn + 90) % 360 } : p))
                  )
                }
              >
                <RotateCw className="h-4 w-4" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={t("delete")}
                disabled={pages.length === 1}
                onClick={() => setPages(pages.filter((_, i) => i !== index))}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap justify-between gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
            <FilePlus2 className="h-4 w-4" />
            {t("add")}
            <input
              type="file"
              accept="application/pdf"
              multiple
              className="sr-only"
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
          <Button disabled={busy} onClick={apply}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t("apply")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
