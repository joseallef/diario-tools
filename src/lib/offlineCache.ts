const BUILD_FILES = "/_next/static/";

/**
 * Removes from the offline cache the build files of older versions: the ones the server no longer
 * has. Cached pages that point to them are brought up to date first, so none is left broken.
 * `inUse` holds the URLs this page loaded, which need no checking.
 */
export async function pruneOldBuildFiles(cache: Cache, inUse: Set<string>): Promise<void> {
  const requests = await cache.keys();
  const isBuildFile = (url: string) => new URL(url).pathname.startsWith(BUILD_FILES);

  const checked = await Promise.allSettled(
    requests
      .filter(({ url }) => isBuildFile(url) && !inUse.has(url))
      .map(async (request) => {
        // Only a clear "not found" counts: offline or with a server error, the file stays.
        const response = await fetch(request.url, { method: "HEAD", cache: "no-store" });
        return response.status === 404 ? request : null;
      })
  );
  const gone = checked.flatMap((result) =>
    result.status === "fulfilled" && result.value ? [result.value] : []
  );
  if (gone.length === 0) return;

  // Without "/_next/": page data names the files relative to it.
  const names = gone.map(({ url }) => new URL(url).pathname.slice("/_next/".length));
  // A failure here throws before anything is deleted.
  for (const request of requests) {
    if (!isBuildFile(request.url)) await updateIfOutdated(cache, request, names);
  }
  await Promise.all(gone.map((request) => cache.delete(request)));
}

/** Replaces a cached page that mentions a missing file, along with what the new one needs. */
async function updateIfOutdated(cache: Cache, request: Request, gone: string[]): Promise<void> {
  const cached = await cache.match(request, { ignoreVary: true });
  if (!cached || !/^text\//.test(cached.headers.get("content-type") ?? "")) return;
  const text = await cached.text();
  if (!gone.some((name) => text.includes(name))) return;

  // Only whole pages can be asked for again; other data is just dropped.
  if (cached.headers.get("content-type")?.startsWith("text/html")) {
    const fresh = await fetch(request.url, { credentials: "omit", cache: "no-store" });
    if (fresh.ok && !fresh.redirected) {
      const page = await fresh.clone().text();
      // Still naming a missing file, it is no newer than ours (an older worker answering offline).
      if (gone.some((name) => page.includes(name))) throw new Error(request.url);
      const files = page.match(/\/_next\/static\/[^"'\\\s)?]+/g) ?? [];
      await Promise.all([...new Set(files)].map((file) => cache.add(file)));
      await cache.put(request.url, fresh);
      return;
    }
    // Only a page that moved or is gone is dropped: a passing refusal keeps everything as it is.
    if (!fresh.redirected && fresh.status !== 404 && fresh.status !== 410) {
      throw new Error(request.url);
    }
  }
  // Moved or gone: without it, the service worker can redirect to the right language.
  await cache.delete(request, { ignoreVary: true });
}
