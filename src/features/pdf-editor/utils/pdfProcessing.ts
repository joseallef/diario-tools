"use client";

import { Signature } from "@/features/pdf-editor/store/editorStore";
import { flattenWidgetsUnder, type Rect } from "@/features/pdf-editor/utils/flattenWidgets";
import { PDFDocument, ParseSpeeds, degrees, type PDFPage } from "pdf-lib";

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Maps a point of the page as the viewer shows it (crop box with /Rotate applied,
 * origin at the top-left) to PDF user space.
 */
function toPdfPoint(
  u: number,
  v: number,
  box: { x: number; y: number; width: number; height: number },
  pageRotation: number
) {
  switch (pageRotation) {
    case 90:
      return { x: box.x + v, y: box.y + u };
    case 180:
      return { x: box.x + box.width - u, y: box.y + v };
    case 270:
      return { x: box.x + box.width - v, y: box.y + box.height - u };
    default:
      return { x: box.x + u, y: box.y + box.height - v };
  }
}

export type PdfInspection =
  | { error: "protected" | "invalid" }
  | { error: null; isSigned: boolean; pageCount: number };

/** Checks, before editing, whether the file can be saved and already carries a digital signature. */
export async function inspectPdf(fileBuffer: ArrayBuffer): Promise<PdfInspection> {
  const raw = new TextDecoder("latin1").decode(fileBuffer);
  let pageCount: number;
  try {
    const pdfDoc = await PDFDocument.load(fileBuffer.slice(0), {
      parseSpeed: ParseSpeeds.Fastest,
    });
    pageCount = pdfDoc.getPageCount();
  } catch {
    // pdf-lib's ES5 build breaks `instanceof EncryptedPDFError`, so look for the trailer's
    // /Encrypt entry, which is always readable in the raw bytes.
    const isEncrypted = /\/Encrypt\s*(?:\d+\s+\d+\s+R|<<)/.test(raw);
    return { error: isEncrypted ? "protected" : "invalid" };
  }
  // A signature dictionary is never compressed: its /ByteRange is readable in the raw bytes.
  return { error: null, isSigned: /\/ByteRange\s*\[/.test(raw), pageCount };
}

/**
 * Burns signatures into the PDF using normalized (0–1) coordinates of the page as displayed.
 * Supports per-signature rotation matching the editor preview.
 */
export async function burnSignaturesIntoPdf(
  fileBuffer: ArrayBuffer,
  signatures: Signature[]
): Promise<Uint8Array> {
  const bufferClone = fileBuffer.slice(0);
  const pdfDoc = await PDFDocument.load(bufferClone, { parseSpeed: ParseSpeeds.Fastest });
  const pages = pdfDoc.getPages();

  const embedCache = new Map<string, Awaited<ReturnType<PDFDocument["embedPng"]>>>();
  // Drawing waits until every field under the page's items is flattened, or it would cover them.
  const pending = new Map<PDFPage, { areas: Rect[]; draws: (() => void)[] }>();

  for (const sig of signatures) {
    const pageIndex = sig.page - 1;
    if (pageIndex < 0 || pageIndex >= pages.length) continue;

    const page = pages[pageIndex];
    const box = page.getCropBox();
    const pageRotation = ((page.getRotation().angle % 360) + 360) % 360;
    const sideways = pageRotation === 90 || pageRotation === 270;
    const viewWidth = sideways ? box.height : box.width;
    const viewHeight = sideways ? box.width : box.height;

    let signatureImage = embedCache.get(sig.content);
    if (!signatureImage) {
      signatureImage = await pdfDoc.embedPng(dataUrlToUint8Array(sig.content));
      embedCache.set(sig.content, signatureImage);
    }

    const width = clamp(sig.width, 0.005, 1) * viewWidth;
    const height = clamp(sig.height, 0.005, 1) * viewHeight;
    const center = toPdfPoint(
      clamp(sig.x, 0, 1) * viewWidth + width / 2,
      clamp(sig.y, 0, 1) * viewHeight + height / 2,
      box,
      pageRotation
    );

    // PDF angles are counterclockwise, CSS clockwise; /Rotate turns the page clockwise.
    const angle = pageRotation - (sig.rotation ?? 0);
    const rad = (angle * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    const reachX = (Math.abs(width * cos) + Math.abs(height * sin)) / 2;
    const reachY = (Math.abs(width * sin) + Math.abs(height * cos)) / 2;
    const work = pending.get(page) ?? { areas: [], draws: [] };
    pending.set(page, work);
    work.areas.push({
      left: center.x - reachX,
      bottom: center.y - reachY,
      right: center.x + reachX,
      top: center.y + reachY,
    });
    work.draws.push(() =>
      // pdf-lib rotates around the bottom-left corner, so offset it from the center.
      page.drawImage(signatureImage, {
        x: center.x - (width / 2) * cos + (height / 2) * sin,
        y: center.y - (width / 2) * sin - (height / 2) * cos,
        width,
        height,
        rotate: degrees(angle),
      })
    );
  }

  for (const [page, { areas, draws }] of pending) {
    flattenWidgetsUnder(page, areas);
    draws.forEach((draw) => draw());
  }

  return pdfDoc.save();
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

export function downloadPdf(data: Uint8Array, filename: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const blob = new Blob([data as any], { type: "application/pdf" });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(url);
}
