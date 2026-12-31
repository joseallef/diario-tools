import { test as base, expect, type Locator, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { readPdf, type PageResult } from "../tests/pdf";

export class EditorPage {
  readonly items: Locator;
  readonly chips: Locator;

  constructor(readonly page: Page) {
    this.items = page.locator("[data-signature]");
    this.chips = page.locator("[data-signature-chip]");
  }

  /** O banner só aparece depois da hidratação: responder a ele garante a página pronta. */
  async goto(path = "/") {
    await this.page.goto(path);
    await this.page.getByRole("button", { name: "Só necessários" }).click();
  }

  async upload(buffer: Buffer) {
    // Pelo disco: o Playwright recusa arquivo de mais de 50 MB passado em memória.
    const file = test.info().outputPath("contrato.pdf");
    await writeFile(file, buffer);
    await this.page.locator("main input[type=file]").first().setInputFiles(file);
  }

  async open(buffer: Buffer) {
    await this.upload(buffer);
    await expect(this.page.locator(".react-pdf__Page canvas")).toBeVisible();
  }

  async createSignature({ remember = false } = {}) {
    await this.page.getByRole("button", { name: "Adicionar Assinatura" }).click();
    const dialog = this.page.getByRole("dialog", { name: "Criar Assinatura" });
    await dialog.getByRole("tab", { name: "Digitar" }).click();
    await dialog.getByLabel("Seu Nome").fill("Maria Silva");
    if (remember) await dialog.getByLabel(/Salvar neste aparelho/).check();
    await dialog.getByRole("button", { name: "Usar assinatura" }).click();
    await expect(dialog).toBeHidden();
  }

  /** Clica na página, em frações (0–1) da largura e da altura. */
  async place(x: number, y: number) {
    const before = await this.items.count();
    await expect(this.page.getByText("Clique em qualquer lugar da página")).toBeVisible();
    const sheet = this.page.locator(".react-pdf__Page");
    const box = await sheet.boundingBox();
    if (!box) throw new Error("página do PDF não está visível");
    await sheet.click({ position: { x: box.width * x, y: box.height * y } });
    await expect(this.items).toHaveCount(before + 1);
  }

  /** Posição do item na tela, nas mesmas frações que `readPdf` devolve. */
  async positionOnScreen() {
    const [item, sheet] = await Promise.all([
      this.items.first().boundingBox(),
      this.page.locator(".react-pdf__Page").boundingBox(),
    ]);
    if (!item || !sheet) throw new Error("item fora da tela");
    return {
      centerX: (item.x + item.width / 2 - sheet.x) / sheet.width,
      centerY: (item.y + item.height / 2 - sheet.y) / sheet.height,
      width: item.width / sheet.width,
      height: item.height / sheet.height,
    };
  }

  /** Arrasta a partir do centro de um elemento, em passos, como o mouse faz. */
  async drag(target: Locator, dx: number, dy: number) {
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    if (!box) throw new Error("alvo do arraste não está visível");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await this.page.mouse.move(x, y);
    await this.page.mouse.down();
    await this.page.mouse.move(x + dx, y + dy, { steps: 8 });
    await this.page.mouse.up();
  }

  async download(button: string | RegExp = "Baixar PDF Assinado"): Promise<{
    name: string;
    pages: PageResult[];
  }> {
    const [download] = await Promise.all([
      this.page.waitForEvent("download"),
      this.page.getByRole("button", { name: button }).click(),
    ]);
    return {
      name: download.suggestedFilename(),
      pages: await readPdf(await readFile(await download.path())),
    };
  }
}

export const test = base.extend<{ editor: EditorPage; blocked: string[] }>({
  /** O que a CSP barrou. Todo teste falha se sobrar algo aqui: a política quebrou o app. */
  blocked: [
    async ({ page }, provide) => {
      const blocked: string[] = [];
      page.on("console", (message) => {
        if (/Content Security Policy/i.test(message.text())) blocked.push(message.text());
      });
      await provide(blocked);
      expect(blocked, "bloqueado pela CSP").toEqual([]);
    },
    { auto: true },
  ],
  editor: async ({ page }, provide) => {
    await provide(new EditorPage(page));
  },
});

export { expect };
