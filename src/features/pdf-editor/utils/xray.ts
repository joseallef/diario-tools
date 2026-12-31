import type { Signature } from "@/features/pdf-editor/store/editorStore";
import type { DocumentProps } from "react-pdf";

export type LoadedPdf = Parameters<NonNullable<DocumentProps["onLoadSuccess"]>>[0];

export interface EmptyField {
  key: string;
  /** Name given by whoever made the form; may be empty */
  label: string;
  isRequired: boolean;
  /** An unsigned digital signature field */
  isSignature: boolean;
  page: number;
  /** Placement as fractions of the displayed page, like `Signature` */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What pdf.js reports about a form field (its own types leave annotations as `any`). */
interface Widget {
  id: string;
  fieldType?: "Tx" | "Btn" | "Ch" | "Sig" | null;
  fieldName?: string;
  alternativeText?: string;
  fieldValue?: string | string[] | null;
  readOnly?: boolean;
  required?: boolean;
  checkBox?: boolean;
  radioButton?: boolean;
  rect: number[];
}

function isEmpty(widget: Widget): boolean {
  const { fieldValue: value } = widget;
  switch (widget.fieldType) {
    case "Tx":
    case "Ch":
      return !(Array.isArray(value) ? value.join("") : (value ?? "")).trim();
    case "Btn":
      // Leaving an optional checkbox unticked is a valid answer; a radio group needs a choice.
      if (widget.radioButton || (widget.checkBox && widget.required)) {
        return !value || value === "Off";
      }
      return false;
    case "Sig":
      return true;
    default:
      return false;
  }
}

/**
 * Lists the form fields still waiting for an answer. pdf.js doesn't tell a signed signature
 * field from an unsigned one, so in a signed document those are left out.
 */
export async function findEmptyFields(pdf: LoadedPdf, isSigned: boolean): Promise<EmptyField[]> {
  const fields = new Map<string, EmptyField>();
  for (let page = 1; page <= pdf.numPages; page++) {
    const pdfPage = await pdf.getPage(page);
    const widgets = (await pdfPage.getAnnotations({ intent: "display" })) as Widget[];
    const viewport = pdfPage.getViewport({ scale: 1 });
    for (const widget of widgets) {
      if (widget.readOnly || (widget.fieldType === "Sig" && isSigned) || !isEmpty(widget)) continue;
      // The same field can appear in several places (radio options, repeated name): list it once.
      const key = widget.fieldName || widget.id;
      if (fields.has(key)) continue;
      const [left, top] = viewport.convertToViewportPoint(widget.rect[0], widget.rect[1]);
      const [right, bottom] = viewport.convertToViewportPoint(widget.rect[2], widget.rect[3]);
      fields.set(key, {
        key,
        label: (widget.alternativeText || widget.fieldName || "").trim(),
        isRequired: Boolean(widget.required),
        isSignature: widget.fieldType === "Sig",
        page,
        x: Math.min(left, right) / viewport.width,
        y: Math.min(top, bottom) / viewport.height,
        width: Math.abs(right - left) / viewport.width,
        height: Math.abs(bottom - top) / viewport.height,
      });
    }
  }
  return [...fields.values()];
}

type Box = Pick<Signature, "x" | "y" | "width" | "height">;

const hasCenterOf = (outer: Box, inner: Box) => {
  const x = inner.x + inner.width / 2;
  const y = inner.y + inner.height / 2;
  return x >= outer.x && x <= outer.x + outer.width && y >= outer.y && y <= outer.y + outer.height;
};

/** The app writes over the page instead of filling the form: an item on top answers the field. */
export function isAnswered(
  field: Box & { page: number },
  items: (Box & Pick<Signature, "page">)[]
): boolean {
  return items.some(
    (item) => item.page === field.page && (hasCenterOf(field, item) || hasCenterOf(item, field))
  );
}

/** Pages with no signature or initials placed here, as inclusive ranges. Dates and text don't count. */
export function findUnsignedRanges(numPages: number, items: Signature[]): [number, number][] {
  const signed = new Set(items.filter((item) => item.type !== "field").map((item) => item.page));
  const ranges: [number, number][] = [];
  for (let page = 1; page <= numPages; page++) {
    if (signed.has(page)) continue;
    const last = ranges.at(-1);
    if (last && last[1] === page - 1) last[1] = page;
    else ranges.push([page, page]);
  }
  return ranges;
}
