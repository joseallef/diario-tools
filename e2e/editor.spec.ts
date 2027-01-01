import { createDigitallySignedPdf, createPdf, createProtectedPdf } from "../tests/pdf";
import { expect, test } from "./editor-page";

for (const rotate of [0, 90, 180, 270]) {
  test(`assina e baixa uma página a ${rotate}°, no lugar clicado`, async ({ editor }) => {
    await editor.goto();
    await editor.open(await createPdf([{ rotate }]));
    await editor.createSignature();
    await editor.place(0.35, 0.4);

    const { name, pages } = await editor.download();
    expect(name).toBe("assinado_contrato.pdf");
    expect(pages[0].images).toHaveLength(1);
    expect(pages[0].images[0].centerX).toBeCloseTo(0.35, 2);
    expect(pages[0].images[0].centerY).toBeCloseTo(0.4, 2);
    expect(pages[0].images[0].rotation).toBeCloseTo(0, 1);
  });
}

test("avisa antes de fechar a aba só enquanto há trabalho não baixado", async ({
  editor,
  page,
}) => {
  /** O navegador pergunta antes de sair quando a página cancela o `beforeunload`. */
  const warns = () =>
    page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));

  await editor.goto();
  await editor.open(await createPdf());
  expect(await warns()).toBe(false);
  await editor.createSignature();
  await editor.place(0.5, 0.5);
  expect(await warns()).toBe(true);
  await editor.download();
  await expect.poll(warns).toBe(false);
});

test("arrastar, redimensionar e girar saem no PDF como na tela", async ({ editor, page }) => {
  await editor.goto();
  await editor.open(await createPdf());
  await editor.createSignature();
  await editor.place(0.4, 0.4);
  const placed = await editor.positionOnScreen();

  await editor.drag(editor.items, 120, 90);
  const moved = await editor.positionOnScreen();
  expect(moved.centerX).toBeGreaterThan(placed.centerX + 0.1);
  expect(moved.centerY).toBeGreaterThan(placed.centerY + 0.05);

  await editor.drag(page.locator('[data-handle="resize-se"]'), 80, 20);
  const resized = await editor.positionOnScreen();
  expect(resized.width).toBeGreaterThan(moved.width + 0.05);

  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Girar à direita" }).click();

  const [{ images }] = (await editor.download()).pages;
  expect(images[0].centerX).toBeCloseTo(resized.centerX, 2);
  expect(images[0].centerY).toBeCloseTo(resized.centerY, 2);
  expect(images[0].width).toBeCloseTo(resized.width, 2);
  expect(images[0].rotation).toBeCloseTo(15, 1);
});

test("a data inserida sai no PDF", async ({ editor, page }) => {
  await editor.goto();
  await editor.open(await createPdf());
  await page.getByRole("button", { name: "Campos" }).click();
  const dialog = page.getByRole("dialog", { name: "Inserir campo" });
  await dialog.getByRole("button", { name: "Inserir" }).first().click();
  await expect(dialog).toBeHidden();
  await editor.place(0.5, 0.5);

  const [{ images }] = (await editor.download()).pages;
  expect(images[0].centerX).toBeCloseTo(0.5, 2);
  expect(images[0].centerY).toBeCloseTo(0.5, 2);
});

test("aplica em todas as páginas e baixa comprimido", async ({ editor, page }) => {
  await editor.goto();
  await editor.open(await createPdf([{}, { size: [800, 600] }, { rotate: 90 }]));
  await editor.createSignature();
  await editor.place(0.35, 0.4);
  await page.getByRole("button", { name: "Aplicar em todas as páginas" }).click();
  await expect(editor.chips).toHaveCount(3);

  const { pages } = await editor.download();
  expect(pages.map(({ images }) => images.length)).toEqual([1, 1, 1]);

  // Num PDF tão pequeno, o app avisa que não compensa e baixa sem comprimir.
  page.on("dialog", (dialog) => dialog.accept());
  const compressed = await editor.download("Baixar comprimido");
  await expect(page.getByText(/Comprimido de|já é compacto/)).toBeVisible();
  expect(compressed.pages).toHaveLength(3);
});

test("ao organizar as páginas, a assinatura acompanha a sua", async ({ editor, page }) => {
  await editor.goto();
  await editor.open(await createPdf([{}, {}, {}], "A"));
  await editor.createSignature();
  await editor.place(0.35, 0.4);

  await page.getByRole("button", { name: "Páginas", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Organizar páginas" });
  await dialog.locator("input[type=file]").setInputFiles({
    name: "anexo.pdf",
    mimeType: "application/pdf",
    buffer: await createPdf([{}], "B"),
  });
  const rows = dialog.getByRole("listitem");
  await expect(rows).toHaveCount(4);
  await rows.nth(1).getByRole("button", { name: "Excluir" }).click();
  await rows.nth(2).getByRole("button", { name: "Girar" }).click();
  await rows.nth(0).getByRole("button", { name: "Descer" }).click();
  await dialog.getByRole("button", { name: "Aplicar" }).click();
  await expect(dialog).toBeHidden();

  const { pages } = await editor.download();
  expect(pages.map(({ text, images }) => [text, images.length])).toEqual([
    ["A3", 0],
    ["A1", 1],
    ["B1", 0],
  ]);
  expect(pages[2].width).toBeGreaterThan(pages[2].height);
});

test.describe("arquivo que não dá para assinar normalmente", () => {
  const cases: { name: string; file: () => Promise<Buffer>; message: string }[] = [
    { name: "com senha", file: createProtectedPdf, message: "está protegido por senha" },
    {
      name: "corrompido",
      file: async () => Buffer.from("%PDF-1.4 lixo"),
      message: "pode estar corrompido",
    },
    {
      name: "acima de 50 MB",
      file: async () => Buffer.concat([await createPdf(), Buffer.alloc(50 * 1024 * 1024, " ")]),
      message: "O arquivo passa de 50 MB",
    },
    {
      name: "já assinado digitalmente",
      file: createDigitallySignedPdf,
      message: "este PDF já tem assinatura digital",
    },
  ];
  for (const { name, file, message } of cases) {
    test(name, async ({ editor, page }) => {
      await editor.goto();
      await editor.upload(await file());
      await expect(page.getByText(message)).toBeVisible();
    });
  }
});
