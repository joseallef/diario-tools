const BUILD_FILES = "/_next/static/";

/**
 * Removes from the offline cache the build files of older versions. Their names are unique to a
 * build, so one the server no longer has will never be asked for again.
 * `inUse` holds the URLs this page loaded, which need no checking.
 */
export async function pruneOldBuildFiles(cache: Cache, inUse: Set<string>): Promise<void> {
  const requests = await cache.keys();
  await Promise.allSettled(
    requests.map(async (request) => {
      if (!new URL(request.url).pathname.startsWith(BUILD_FILES) || inUse.has(request.url)) return;
      // Only a clear "not found" removes: offline or with a server error, the file stays.
      const response = await fetch(request.url, { method: "HEAD", cache: "no-store" });
      if (response.status === 404) await cache.delete(request);
    })
  );
}
