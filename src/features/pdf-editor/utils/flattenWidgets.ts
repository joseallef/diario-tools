import {
  concatTransformationMatrix,
  drawObject,
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFStream,
  popGraphicsState,
  pushGraphicsState,
  type PDFPage,
} from "pdf-lib";

/** Corners in PDF user space */
export interface Rect {
  left: number;
  bottom: number;
  right: number;
  top: number;
}

const HIDDEN = 1 << 1;
/** Hidden or NoView: the field isn't on screen, so it must not be drawn either */
const NOT_SHOWN = HIDDEN | (1 << 5);

function toNumbers(array: PDFArray | undefined): number[] | null {
  if (!array) return null;
  const numbers = array.asArray().map((_, i) => array.lookupMaybe(i, PDFNumber)?.asNumber());
  return numbers.every((n) => n !== undefined) ? (numbers as number[]) : null;
}

function toRect(numbers: number[] | null): Rect | null {
  if (numbers?.length !== 4) return null;
  const [x1, y1, x2, y2] = numbers;
  return {
    left: Math.min(x1, x2),
    bottom: Math.min(y1, y2),
    right: Math.max(x1, x2),
    top: Math.max(y1, y2),
  };
}

const overlaps = (a: Rect, b: Rect) =>
  a.left < b.right && b.left < a.right && a.bottom < b.top && b.bottom < a.top;

/** The drawing the field shows now: a stream, or one stream per state (ticked, unticked). */
function findAppearance(widget: PDFDict): { ref: PDFRef; stream: PDFStream } | null {
  const normal = PDFName.of("N");
  const appearances = widget.lookupMaybe(PDFName.of("AP"), PDFDict);
  let entry = appearances?.get(normal);
  const value = appearances?.lookup(normal);
  if (value instanceof PDFDict) {
    const state = widget.lookupMaybe(PDFName.of("AS"), PDFName);
    entry = state && value.get(state);
  }
  if (!(entry instanceof PDFRef)) return null;
  const stream = widget.context.lookup(entry);
  return stream instanceof PDFStream ? { ref: entry, stream } : null;
}

/** Maps the appearance's own box onto the field's rectangle (PDF 32000-1, 12.5.5). */
function fitAppearance(stream: PDFStream, rect: Rect) {
  const box = toRect(toNumbers(stream.dict.lookupMaybe(PDFName.of("BBox"), PDFArray)));
  if (!box) return null;
  const matrix = toNumbers(stream.dict.lookupMaybe(PDFName.of("Matrix"), PDFArray));
  const [a, b, c, d, e, f] = matrix?.length === 6 ? matrix : [1, 0, 0, 1, 0, 0];
  const corners = [
    [box.left, box.bottom],
    [box.right, box.bottom],
    [box.left, box.top],
    [box.right, box.top],
  ].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
  const left = Math.min(...corners.map(([x]) => x));
  const bottom = Math.min(...corners.map(([, y]) => y));
  const width = Math.max(...corners.map(([x]) => x)) - left;
  const height = Math.max(...corners.map(([, y]) => y)) - bottom;
  if (!width || !height) return null;
  const scaleX = (rect.right - rect.left) / width;
  const scaleY = (rect.top - rect.bottom) / height;
  return concatTransformationMatrix(
    scaleX,
    0,
    0,
    scaleY,
    rect.left - left * scaleX,
    rect.bottom - bottom * scaleY
  );
}

function flattenWidget(page: PDFPage, widget: PDFDict, areas: Rect[]) {
  if (widget.lookup(PDFName.of("Subtype")) !== PDFName.of("Widget")) return;
  const flags = widget.lookupMaybe(PDFName.of("F"), PDFNumber)?.asNumber() ?? 0;
  const rect = toRect(toNumbers(widget.lookupMaybe(PDFName.of("Rect"), PDFArray)));
  if (flags & NOT_SHOWN || !rect || !areas.some((area) => overlaps(area, rect))) return;

  const appearance = findAppearance(widget);
  const placement = appearance && fitAppearance(appearance.stream, rect);
  if (appearance && placement) {
    const name = page.node.newXObject("FlatField", appearance.ref);
    page.pushOperators(pushGraphicsState(), placement, drawObject(name), popGraphicsState());
  }
  widget.set(PDFName.of("F"), PDFNumber.of(flags | HIDDEN));
}

/**
 * Form fields are painted over the page, so an opaque one hides whatever is written under it.
 * Turns the fields touched by `areas` into plain page content; call it before drawing there.
 * Every other field stays fillable.
 */
export function flattenWidgetsUnder(page: PDFPage, areas: Rect[]) {
  const annotations = page.node.Annots();
  if (!annotations) return;
  for (let i = 0; i < annotations.size(); i++) {
    const widget = annotations.lookup(i);
    if (!(widget instanceof PDFDict)) continue;
    try {
      flattenWidget(page, widget, areas);
    } catch {
      /* a malformed field stays as it is: it must not stop the document from being saved */
    }
  }
}
