import { afterEach, describe, expect, it, vi } from "vitest";
import { pruneOldBuildFiles } from "./offlineCache";

const SITE = "https://site.test";
const OLD = "/_next/static/velho.js";
const NEW = "/_next/static/novo.js";

const html = (file: string) =>
  new Response(`<script src="${file}"></script>`, { headers: { "content-type": "text/html" } });

const absolute = (key: string | { url: string }) =>
  new URL(typeof key === "string" ? key : key.url, SITE).href;

/** Cache em memória com uma página antiga em cada um dos endereços dados. */
function fakeCache(pages: string[] = []) {
  const stored = new Map<string, Response>(
    ["/_next/static/em-uso.js", "/_next/static/atual.js", OLD].map((path) => [
      SITE + path,
      new Response("js", { headers: { "content-type": "application/javascript" } }),
    ])
  );
  for (const page of pages) stored.set(SITE + page, html(OLD));
  const cache = {
    keys: async () => [...stored.keys()].map((url) => ({ url })),
    match: async (key: string) => stored.get(absolute(key))?.clone(),
    delete: async (key: string) => stored.delete(absolute(key)),
    put: async (key: string, response: Response) => void stored.set(absolute(key), response),
    add: async (key: string) => void stored.set(absolute(key), new Response("js")),
  } as unknown as Cache;
  const has = (path: string) => stored.has(SITE + path);
  const text = (path: string) =>
    stored
      .get(SITE + path)
      ?.clone()
      .text();
  return { cache, has, text };
}

/** Servidor depois de uma versão nova: o arquivo velho sumiu e as páginas citam o novo. */
function server(page: (url: string) => Response | Promise<Response> = () => html(NEW)) {
  const fetch = vi.fn(async (url: string, options?: RequestInit) => {
    if (options?.method !== "HEAD") return page(url);
    return new Response(null, { status: url.endsWith(OLD) ? 404 : 200 });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const inUse = new Set([`${SITE}/_next/static/em-uso.js`]);

describe("pruneOldBuildFiles", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("apaga só o arquivo de build que o servidor não tem mais", async () => {
    const fetch = server();
    const { cache, has } = fakeCache();
    await pruneOldBuildFiles(cache, inUse);
    expect(has(OLD)).toBe(false);
    expect(has("/_next/static/atual.js")).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("atualiza a página antiga e guarda os arquivos da nova", async () => {
    server();
    const { cache, has, text } = fakeCache(["/guias/x", "/?utm_source=x"]);
    await pruneOldBuildFiles(cache, inUse);
    for (const page of ["/guias/x", "/?utm_source=x"]) expect(await text(page)).toContain(NEW);
    expect(has(NEW)).toBe(true);
    expect(has(OLD)).toBe(false);
  });

  it("descarta a página que agora redireciona", async () => {
    server(() => {
      const moved = html(NEW);
      Object.defineProperty(moved, "redirected", { value: true });
      return moved;
    });
    const { cache, has } = fakeCache(["/"]);
    await pruneOldBuildFiles(cache, inUse);
    expect(has("/")).toBe(false);
    expect(has(OLD)).toBe(false);
  });

  it.each([
    ["a internet cai", () => Promise.reject(new TypeError("offline"))],
    ["o servidor falha", () => new Response(null, { status: 503 })],
    ["a hospedagem recusa por um momento", () => new Response(null, { status: 429 })],
    ["a resposta é a própria cópia antiga", () => html(OLD)],
  ])("não apaga nada se %s ao atualizar a página", async (_, answer) => {
    server(answer);
    const { cache, has, text } = fakeCache(["/guias/x"]);
    await expect(pruneOldBuildFiles(cache, inUse)).rejects.toThrow();
    expect(await text("/guias/x")).toContain(OLD);
    expect(has(OLD)).toBe(true);
  });

  it("tira do cache a página que não existe mais", async () => {
    server(() => new Response(null, { status: 404 }));
    const { cache, has } = fakeCache(["/guias/x"]);
    await pruneOldBuildFiles(cache, inUse);
    expect(has("/guias/x")).toBe(false);
    expect(has(OLD)).toBe(false);
  });

  it("não apaga nada sem internet", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    const { cache, has } = fakeCache(["/guias/x"]);
    await pruneOldBuildFiles(cache, inUse);
    expect(has(OLD)).toBe(true);
  });
});
