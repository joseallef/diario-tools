"use client";

import { PDFDocument } from "pdf-lib";
import { pdfjs } from "react-pdf";

/** About 108 dpi: readable on screen and in print, much smaller for scans and photos. */
const RENDER_SCALE = 1.5;
const MAX_SIDE = 2200;

/** Rebuilds every page as a JPEG. Text stops being selectable. */
export async function compressPdf(data: Uint8Array): Promise<Uint8Array> {
  const source = await pdfjs.getDocument({ data: data.slice() }).promise;
  const output = await PDFDocument.create();
  try {
    for (let n = 1; n <= source.numPages; n++) {
      const page = await source.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(RENDER_SCALE, MAX_SIDE / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const jpeg = await output.embedJpg(canvas.toDataURL("image/jpeg", 0.7));
      output
        .addPage([base.width, base.height])
        .drawImage(jpeg, { x: 0, y: 0, width: base.width, height: base.height });
      canvas.width = canvas.height = 0;
    }
  } finally {
    await source.destroy();
  }
  return output.save();
}
