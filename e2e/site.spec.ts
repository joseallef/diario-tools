import { createPdf } from "../tests/pdf";
import { expect, test } from "./editor-page";

test("abre, assina e baixa sem internet", async ({ editor, page, context }) => {
  await editor.goto();
  // O app guarda o editor em segundo plano; a versão em inglês é das últimas a entrar.
  await page.waitForFunction(
    async () => {
      const urls = (await Promise.all((await caches.keys()).map((k) => caches.open(k)))).map((c) =>
        c.keys()
      );
      const cached = (await Promise.all(urls)).flat().map((request) => request.url);
      return (
        cached.some((url) => url.includes("pdf.worker")) && cached.includes(`${location.origin}/en`)
      );
    },
    null,
    { polling: 250 }
  );

  await context.setOffline(true);
  await page.reload();
  // A preferência de cookies só responde depois da hidratação.
  await page.getByRole("button", { name: "Preferências de cookies" }).click();
  await page.getByRole("button", { name: "Cancelar" }).click();
  await editor.open(await createPdf());
  await editor.createSignature();
  await editor.place(0.5, 0.5);
  expect((await editor.download()).pages[0].images).toHaveLength(1);
});

test("o cache offline esquece os arquivos de versões antigas", async ({ editor, page }) => {
  await editor.goto();
  const old = "/_next/static/chunks/versao-antiga.js";
  const saved = "/privacidade?guardada";
  await page.evaluate(
    async ([file, path]) => {
      const cache = await caches.open("diariotools-v1");
      await cache.put(file, new Response("antigo"));
      const html = `<script src="${file}"></script>`;
      await cache.put(path, new Response(html, { headers: { "content-type": "text/html" } }));
    },
    [old, saved]
  );
  await page.reload();
  const read = (url: string) =>
    page.evaluate(async (key) => (await (await caches.match(key))?.text()) ?? null, url);
  await expect.poll(() => read(old)).toBeNull();
  // A página que citava o arquivo foi atualizada, não perdida.
  expect(await read(saved)).toContain("<html");
});

test("pedido sem cache nunca é respondido pela cópia offline", async ({
  editor,
  page,
  context,
}) => {
  await editor.goto();
  await page.waitForFunction(
    async () => !!navigator.serviceWorker.controller && !!(await caches.match("/"))
  );
  await context.setOffline(true);
  const answered = (cache: RequestCache) =>
    page.evaluate(
      (mode) =>
        fetch("/", { cache: mode }).then(
          () => true,
          () => false
        ),
      cache
    );
  expect(await answered("default")).toBe(true);
  expect(await answered("no-store")).toBe(false);
});

test("ícones, SEO e páginas públicas respondem", async ({ request }) => {
  const paths = [
    "/icon",
    "/icon1",
    "/apple-icon",
    "/opengraph-image",
    "/manifest.webmanifest",
    "/robots.txt",
    "/privacidade",
    "/en/termos",
  ];
  for (const path of paths) {
    expect.soft((await request.get(path)).status(), path).toBe(200);
  }

  for (const path of ["/", "/en"]) {
    const html = await (await request.get(path)).text();
    expect.soft(html, path).toContain('property="og:image"');
  }

  const sitemap = await (await request.get("/sitemap.xml")).text();
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  expect(urls.length).toBeGreaterThan(0);
  for (const url of urls) {
    const { pathname } = new URL(url);
    expect.soft((await request.get(pathname)).status(), pathname).toBe(200);
  }
});
