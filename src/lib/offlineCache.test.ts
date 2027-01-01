import { afterEach, describe, expect, it, vi } from "vitest";
import { pruneOldBuildFiles } from "./offlineCache";

const SITE = "https://site.test";
const urls = ["/", "/_next/static/em-uso.js", "/_next/static/atual.js", "/_next/static/velho.js"];

function fakeCache() {
  const stored = new Set(urls.map((path) => SITE + path));
  const cache = {
    keys: async () => [...stored].map((url) => ({ url })),
    delete: async (request: { url: string }) => stored.delete(request.url),
  } as unknown as Cache;
  return { cache, paths: () => [...stored].map((url) => url.slice(SITE.length)) };
}

const inUse = new Set([`${SITE}/_next/static/em-uso.js`]);

describe("pruneOldBuildFiles", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("apaga só o arquivo de build que o servidor não tem mais", async () => {
    const fetch = vi.fn(async (url: string) => ({ status: url.endsWith("velho.js") ? 404 : 200 }));
    vi.stubGlobal("fetch", fetch);
    const { cache, paths } = fakeCache();
    await pruneOldBuildFiles(cache, inUse);
    expect(paths()).toEqual(urls.slice(0, 3));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["sem internet", () => Promise.reject(new TypeError("offline"))],
    ["com erro no servidor", () => Promise.resolve({ status: 503 })],
  ])("não apaga nada %s", async (_, answer) => {
    vi.stubGlobal("fetch", vi.fn(answer));
    const { cache, paths } = fakeCache();
    await pruneOldBuildFiles(cache, inUse);
    expect(paths()).toEqual(urls);
  });
});
