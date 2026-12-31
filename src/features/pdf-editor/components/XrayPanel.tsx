"use client";

import { useEditorStore } from "@/features/pdf-editor/store/editorStore";
import type { SignatureSpot, SpotSearch } from "@/features/pdf-editor/utils/signatureSpots";
import { findUnsignedRanges, type EmptyField } from "@/features/pdf-editor/utils/xray";
import {
  ChevronDown,
  CircleCheck,
  Loader2,
  PenLine,
  ScanSearch,
  TriangleAlert,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

/** Entries shown per list before "show all" */
const PREVIEW_COUNT = 8;

interface XrayPanelProps {
  /** Empty fields with nothing placed over them; null while the document is being read */
  fields: EmptyField[] | null;
  /** The form couldn't be read, so its fields are unknown */
  hasFailed: boolean;
  onGoToPage: (page: number) => void;
  onGoToField: (field: EmptyField) => void;
  /** Places to sign; null while searching, "failed" if the search broke */
  spots: SpotSearch | "failed" | null;
  /** The ones still without a signature */
  pendingSpots: SignatureSpot[];
  onGoToSpot: (spot: SignatureSpot) => void;
}

function Finding({ isDone, children }: { isDone: boolean; children: ReactNode }) {
  const Icon = isDone ? CircleCheck : TriangleAlert;
  return (
    <div className="flex gap-2">
      <Icon
        aria-hidden
        className={`mt-0.5 h-4 w-4 shrink-0 ${isDone ? "text-primary" : "text-amber-600 dark:text-amber-400"}`}
      />
      <div className="min-w-0 flex-1 space-y-2">{children}</div>
    </div>
  );
}

function Shortcuts<T>({ items, render }: { items: T[]; render: (item: T) => ReactNode }) {
  const t = useTranslations("XrayPanel");
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? items : items.slice(0, PREVIEW_COUNT);
  return (
    <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
      {visible.map(render)}
      {visible.length < items.length && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="cursor-pointer px-2 py-1 text-xs font-medium text-primary hover:underline"
        >
          {t("showAll", { count: items.length })}
        </button>
      )}
    </div>
  );
}

const shortcutClassName =
  "max-w-full cursor-pointer truncate rounded-full border border-border bg-background px-3 py-1 text-xs text-foreground transition-colors hover:border-primary hover:bg-primary/10";

/** What still deserves a look before sending the document. */
export function XrayPanel({
  fields,
  hasFailed,
  onGoToPage,
  onGoToField,
  spots,
  pendingSpots,
  onGoToSpot,
}: XrayPanelProps) {
  const t = useTranslations("XrayPanel");
  const { numPages, signatures, isDigitallySigned } = useEditorStore();

  const ranges = findUnsignedRanges(numPages, signatures);
  const unsignedCount = ranges.reduce((sum, [first, last]) => sum + last - first + 1, 0);
  const isReading = numPages === 0 || (fields === null && !hasFailed);
  const pending =
    Number(unsignedCount > 0) +
    Number(hasFailed || (fields?.length ?? 0) > 0) +
    Number(isDigitallySigned);

  const describeSpots = () => {
    if (spots === null) return t("spots.searching");
    if (spots === "failed") return t("spots.failed");
    if (pendingSpots.length > 0) return t("spots.found", { count: pendingSpots.length });
    if (spots.spots.length > 0) return t("spots.done");
    return t(spots.isScan ? "spots.scan" : "spots.none");
  };

  return (
    <details open className="group w-full rounded-lg border border-border bg-card shadow-sm">
      <summary className="flex cursor-pointer list-none items-center gap-2 p-3 text-sm [&::-webkit-details-marker]:hidden">
        <ScanSearch aria-hidden className="h-4 w-4 shrink-0 text-primary" />
        <span className="font-semibold text-foreground">{t("title")}</span>
        <span role="status" className="flex-1 text-right text-xs text-muted-foreground">
          {isReading ? t("reading") : t("summary", { count: pending })}
        </span>
        <ChevronDown
          aria-hidden
          className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
        />
      </summary>

      <div className="space-y-3 border-t border-border p-3 text-sm text-foreground">
        {isDigitallySigned && (
          <Finding isDone={false}>
            <p role="alert">{t("digitallySigned")}</p>
          </Finding>
        )}

        {isReading ? (
          <Loader2 aria-hidden className="h-4 w-4 animate-spin text-primary" />
        ) : (
          <>
            <Finding isDone={unsignedCount === 0}>
              <p>{t("unsignedPages", { count: unsignedCount, total: numPages })}</p>
              {unsignedCount > 0 && numPages > 1 && (
                <Shortcuts
                  items={ranges}
                  render={([first, last]) => (
                    <button
                      key={first}
                      type="button"
                      onClick={() => onGoToPage(first)}
                      className={shortcutClassName}
                    >
                      {first === last ? t("page", { page: first }) : t("pages", { first, last })}
                    </button>
                  )}
                />
              )}
            </Finding>

            {/* A suggestion, not something to fix: it doesn't count as pending */}
            <div className="flex gap-2">
              <PenLine aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <div className="min-w-0 flex-1 space-y-2">
                <p>{describeSpots()}</p>
                {pendingSpots.length > 0 && (
                  <Shortcuts
                    items={pendingSpots}
                    render={(spot) => (
                      <button
                        key={spot.key}
                        type="button"
                        onClick={() => onGoToSpot(spot)}
                        className={shortcutClassName}
                      >
                        {spot.label || t("signatureField")}
                        {` · ${t("page", { page: spot.page })}`}
                      </button>
                    )}
                  />
                )}
              </div>
            </div>

            <Finding isDone={!hasFailed && fields?.length === 0}>
              <p>
                {hasFailed || !fields
                  ? t("fieldsFailed")
                  : t("emptyFields", { count: fields.length })}
              </p>
              {fields && fields.length > 0 && (
                <Shortcuts
                  items={fields}
                  render={(field) => (
                    <button
                      key={field.key}
                      type="button"
                      onClick={() => onGoToField(field)}
                      className={shortcutClassName}
                    >
                      {field.label || t(field.isSignature ? "signatureField" : "unnamedField")}
                      {field.isRequired && ` (${t("required")})`}
                      {` · ${t("page", { page: field.page })}`}
                    </button>
                  )}
                />
              )}
            </Finding>
          </>
        )}

        <p className="text-xs text-muted-foreground">{t("limits")}</p>
      </div>
    </details>
  );
}
