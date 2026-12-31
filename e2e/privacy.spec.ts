import { createPdf } from "../tests/pdf";
import { expect, test } from "./editor-page";

const SAVED_KEY = "diariotools:signature";

test("assinar um PDF não envia nada para fora do aparelho", async ({ editor, page, baseURL }) => {
  const suspicious: string[] = [];
  page.on("request", (request) => {
    const { protocol, origin } = new URL(request.url());
    if (!protocol.startsWith("http")) return; // blob: e data: ficam no navegador
    if (origin !== baseURL || request.method() !== "GET" || request.postData()) {
      suspicious.push(`${request.method()} ${request.url()}`);
    }
  });
  page.on("websocket", (socket) => suspicious.push(`WebSocket ${socket.url()}`));

  await editor.goto();
  await editor.open(await createPdf());
  await editor.createSignature();
  await editor.place(0.5, 0.5);
  await editor.download();

  expect(suspicious).toEqual([]);
});

test("o Google Analytics só carrega depois do aceite", async ({ page }) => {
  const calls: string[] = [];
  await page.route(/google-analytics\.com|googletagmanager\.com/, (route) => {
    calls.push(route.request().url());
    return route.fulfill({ contentType: "text/javascript", body: "" });
  });

  await page.goto("/");
  const accept = page.getByRole("button", { name: "Aceitar todos" });
  await expect(accept).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(calls).toEqual([]);

  await accept.click();
  await expect.poll(() => calls.length).toBeGreaterThan(0);
});

test("a assinatura só fica salva se a pessoa pedir, e dá para apagar", async ({ editor, page }) => {
  const saved = () => page.evaluate((key) => localStorage.getItem(key), SAVED_KEY);

  await editor.goto();
  await editor.open(await createPdf());
  await editor.createSignature();
  expect(await saved()).toBeNull();

  await page.keyboard.press("Escape");
  await editor.createSignature({ remember: true });
  expect(await saved()).toContain("data:image/png");

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Adicionar Assinatura" }).click();
  await page.getByRole("button", { name: "Apagar" }).click();
  expect(await saved()).toBeNull();
});
