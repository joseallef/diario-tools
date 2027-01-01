"use client";

import { pruneOldBuildFiles } from "@/lib/offlineCache";
import { useEffect } from "react";

const CACHE = "diariotools-v1";
/** Portuguese and English home pages: the editor lives on both. */
const HOME_PAGES = ["/", "/en"];

/** Build files this page has requested so far. */
const loadedBuildFiles = () =>
  performance
    .getEntriesByType("resource")
    .map((entry) => entry.name)
    .filter((name) => name.startsWith(`${location.origin}/_next/static/`));

/**
 * Registers the service worker and caches what the editor needs to run offline.
 * `loadEditor` must be the same import the page uses to open the editor: a second
 * `import()` elsewhere is split into different chunks, and the real ones go uncached.
 */
export function OfflineSupport({ loadEditor }: { loadEditor: () => Promise<unknown> }) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    const prepare = async () => {
      await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      // Load the editor now: it is otherwise only fetched when a PDF is opened.
      await loadEditor();
      const worker = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const cache = await caches.open(CACHE);
      const current = new Set([new URL(worker, location.href).href, ...loadedBuildFiles()]);
      const results = await Promise.allSettled([
        ...[...current].map((url) => cache.add(url)),
        ...HOME_PAGES.map(async (path) => {
          // Without credentials, so the response can't change the visitor's language cookie.
          const response = await fetch(path, { credentials: "omit" });
          // Browsers refuse a redirected response as the answer to a navigation.
          if (response.ok && !response.redirected) await cache.put(path, response);
          else if (!response.redirected) throw new Error(path);
        }),
      ]);
      // With anything missing, an older copy may still be what makes the app open offline.
      if (results.every((result) => result.status === "fulfilled")) {
        await pruneOldBuildFiles(cache, new Set([...current, ...loadedBuildFiles()]));
      }
    };

    prepare().catch(() => {
      /* offline support is optional */
    });
  }, [loadEditor]);

  return null;
}
