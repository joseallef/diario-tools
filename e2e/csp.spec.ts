import type { Page } from "@playwright/test";
import { createPdf } from "../tests/pdf";
import { expect, test } from "./editor-page";

const OUTSIDE = "https://fora.example";

/** Registra o que chega a sair do navegador; o que a CSP barra nem passa por aqui. */
async function watchOutside(page: Page) {
  const calls: string[] = [];
  await page.context().route(`${OUTSIDE}/**`, (route) => {
    calls.push(route.request().url());
    return route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      contentType: "text/javascript",
      body: "window.invadido = true",
    });
  });
  return calls;
}

test("com o PDF aberto, nada na página consegue mandar dados para fora", async ({
  editor,
  page,
  blocked,
}) => {
  const calls = await watchOutside(page);
  await editor.goto();
  await editor.open(await createPdf());

  const results = await page.evaluate(async (outside) => {
    const load = (tag: "img" | "script", src: string) =>
      new Promise<string>((resolve) => {
        const element = document.createElement(tag);
        element.onload = () => resolve("passou");
        element.onerror = () => resolve("barrado");
        element.src = src;
        document.body.append(element);
        setTimeout(() => resolve("barrado"), 2000);
      });
    const inline = document.createElement("script");
    inline.textContent = "window.invadido = true";
    document.body.append(inline);
    navigator.sendBeacon(`${outside}/beacon`, "pdf");
    return {
      fetch: await fetch(`${outside}/fetch`).then(
        () => "passou",
        () => "barrado"
      ),
      imagem: await load("img", `${outside}/img.gif`),
      script: await load("script", `${outside}/script.js`),
      inline: "invadido" in window ? "passou" : "barrado",
    };
  }, OUTSIDE);

  expect(results).toEqual({
    fetch: "barrado",
    imagem: "barrado",
    script: "barrado",
    inline: "barrado",
  });

  const worker = page.workers().find((candidate) => candidate.url().includes("pdf.worker"));
  if (!worker) throw new Error("worker do PDF não encontrado");
  const fromWorker = await worker.evaluate(
    (url) =>
      fetch(url).then(
        () => "passou",
        () => "barrado"
      ),
    `${OUTSIDE}/worker`
  );
  expect(fromWorker).toBe("barrado");

  expect(calls).toEqual([]);
  expect(blocked.length).toBeGreaterThan(0);
  blocked.length = 0; // aqui o bloqueio é o esperado
});

test("o Analytics aceito funciona, mesmo depois de trocar o idioma", async ({ page }) => {
  const collected: string[] = [];
  await page.route(/googletagmanager\.com\/gtag/, (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `fetch("https://region1.google-analytics.com/g/collect", { method: "POST", mode: "no-cors" });`,
    })
  );
  await page.route(/google-analytics\.com/, (route) => {
    collected.push(route.request().url());
    return route.fulfill({ status: 204 });
  });

  await page.goto("/");
  await expect(page.getByRole("button", { name: "Aceitar todos" })).toBeVisible();
  await page.evaluate(() => Object.assign(window, { semRecarregar: true }));
  await page.getByRole("button", { name: "Alterar idioma" }).click();
  await page.getByRole("button", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en$/);
  await page.getByRole("button", { name: "Accept all" }).click();

  await expect.poll(() => collected.length).toBeGreaterThan(0);
  const state = await page.evaluate(() => ({
    semRecarregar: "semRecarregar" in window,
    comandos: (window as unknown as { dataLayer: IArguments[] }).dataLayer.map((args) => args[0]),
  }));
  expect(state.semRecarregar).toBe(true);
  // "config" vem do script inline do Google: só roda se o nonce for o do documento.
  expect(state.comandos).toEqual(expect.arrayContaining(["consent", "config"]));
});

test("o tema escuro salvo entra antes da página aparecer", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.locator("html")).toHaveClass(/dark/);
});

test("todas as páginas saem com a CSP, com um nonce novo por visita", async ({ request }) => {
  const nonces = new Set<string>();
  const paths = ["/", "/", "/en", "/privacidade", "/en/termos", "/guia", "/nao-existe"];
  for (const path of paths) {
    const response = await request.get(path);
    const csp = response.headers()["content-security-policy"] ?? "";
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1] ?? "";
    expect.soft(nonce, path).not.toBe("");
    nonces.add(nonce);

    const scripts = (await response.text()).match(/<script\b[^>]*>/g) ?? [];
    const loose = scripts.filter(
      (tag) => !tag.includes(`nonce="${nonce}"`) && !tag.includes("application/ld+json")
    );
    expect.soft(loose, path).toEqual([]);
  }
  expect(nonces.size).toBe(paths.length);
});
