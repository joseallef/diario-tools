"use client";

import { useEffect } from "react";

/** Registers the service worker and caches what the editor needs to run offline. */
export function OfflineSupport() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    const prepare = async () => {
      await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      // Load the editor now: it is otherwise only fetched when a PDF is opened.
      await import("@/features/pdf-editor/components/PdfViewer");
      const worker = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const loaded = performance
        .getEntriesByType("resource")
        .map((entry) => entry.name)
        .filter((name) => name.startsWith(`${location.origin}/_next/static/`));
      const cache = await caches.open("diariotools-v1");
      await Promise.allSettled(
        [...new Set([location.href, worker, ...loaded])].map((url) => cache.add(url))
      );
    };

    prepare().catch(() => {
      /* offline support is optional */
    });
  }, []);

  return null;
}
