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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DEFAULT_SIGNATURE_FONT,
  getSignatureFont,
  signatureFontVariablesClassName,
} from "@/features/pdf-editor/config/signatureFonts";
import type { PendingSignature } from "@/features/pdf-editor/store/editorStore";
import {
  getImageDimensions,
  renderTypedSignature,
  trimTransparentPng,
} from "@/features/pdf-editor/utils/signatureImage";
import { TextCursorInput } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

type Kind = "date" | "text" | "initials";

interface FieldsDialogProps {
  onConfirm: (payload: {
    dataUrl: string;
    type: PendingSignature["type"];
    aspectRatio: number;
  }) => void;
}

const today = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

/** "2026-12-30" as 30/12/2026, or as Dec 30, 2026 in English, where day/month order is ambiguous. */
const formatDate = (iso: string, locale: string) => {
  if (locale !== "en") return iso.split("-").reverse().join("/");
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(iso)
  );
};

export function FieldsDialog({ onConfirm }: FieldsDialogProps) {
  const t = useTranslations("FieldsDialog");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [text, setText] = useState("");
  const [initials, setInitials] = useState("");

  const insert = async (kind: Kind) => {
    const typed = { date, text, initials }[kind];
    if (!typed.trim()) return;
    const value = kind === "date" ? formatDate(typed, locale) : typed;
    const font = getSignatureFont(DEFAULT_SIGNATURE_FONT);
    const rendered =
      kind === "initials"
        ? await renderTypedSignature(value.trim(), font.family, font.renderScale, font.fontStyle)
        : await renderTypedSignature(value.trim(), "Arial, Helvetica, sans-serif");
    const dataUrl = await trimTransparentPng(rendered);
    const { width, height } = await getImageDimensions(dataUrl);
    onConfirm({
      dataUrl,
      type: kind === "initials" ? "text" : "field",
      aspectRatio: width / Math.max(height, 1),
    });
    setOpen(false);
  };

  const rows = [
    { kind: "date", value: date, set: setDate, type: "date" },
    { kind: "text", value: text, set: setText, type: "text" },
    { kind: "initials", value: initials, set: setInitials, type: "text" },
  ] as const;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="cursor-pointer gap-2">
          <TextCursorInput className="h-4 w-4" />
          {t("trigger")}
        </Button>
      </DialogTrigger>
      <DialogContent className={`sm:max-w-md ${signatureFontVariablesClassName}`}>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        {rows.map((row) => (
          <form
            key={row.kind}
            className="space-y-1"
            onSubmit={(e) => {
              e.preventDefault();
              insert(row.kind);
            }}
          >
            <Label htmlFor={`field-${row.kind}`}>{t(`${row.kind}.label`)}</Label>
            <div className="flex gap-2">
              <Input
                id={`field-${row.kind}`}
                type={row.type}
                value={row.value}
                maxLength={row.kind === "initials" ? 6 : 120}
                onChange={(e) => row.set(e.target.value)}
              />
              <Button type="submit" disabled={!row.value.trim()}>
                {t("insert")}
              </Button>
            </div>
          </form>
        ))}
      </DialogContent>
    </Dialog>
  );
}
