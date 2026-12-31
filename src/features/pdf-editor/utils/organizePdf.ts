"use client";

import { PDFDocument, degrees } from "pdf-lib";

export interface PageItem {
  key: string;
  /** Index in the list of source files (0 is the document being edited) */
  source: number;
  page: number;
  /** Extra clockwise rotation chosen by the user */
  turn: number;
}

export async function organizePdf(sources: ArrayBuffer[], pages: PageItem[]): Promise<Uint8Array> {
  const output = await PDFDocument.create();
  const loaded = await Promise.all(sources.map((buffer) => PDFDocument.load(buffer.slice(0))));
  // Copy each source's pages in one call so shared fonts and images aren't duplicated.
  const copies = await Promise.all(
    loaded.map((doc, source) =>
      output.copyPages(
        doc,
        pages.filter((item) => item.source === source).map((item) => item.page)
      )
    )
  );
  const next = loaded.map(() => 0);
  for (const item of pages) {
    const page = copies[item.source][next[item.source]++];
    if (item.turn) page.setRotation(degrees((page.getRotation().angle + item.turn) % 360));
    output.addPage(page);
  }
  return output.save();
}
