import { createDocument, type Drawing } from "../tests/pdf";
import { expect, test } from "./editor-page";

const contract: Drawing = {
  texts: [
    ["CONTRATANTE", 130, 186],
    ["CONTRATADO", 400, 186],
  ],
  lines: [
    [80, 280, 200],
    [340, 540, 200],
  ],
};

test("acha onde assinar, assina com um clique e repete a assinatura", async ({ editor, page }) => {
  await editor.goto();
  await editor.open(await createDocument([{ texts: [["Cláusula 1", 60, 700]] }, contract]));
  await expect(page.getByText("Encontrei 2 lugares prováveis")).toBeVisible();

  await page.getByRole("button", { name: "CONTRATANTE · Pág. 2" }).click();
  const spots = page.locator("[data-signature-spot]");
  await expect(spots).toHaveCount(2);
  await spots.first().getByRole("button", { name: "Assinar aqui" }).click();
  const dialog = page.getByRole("dialog", { name: "Criar Assinatura" });
  await dialog.getByRole("tab", { name: "Digitar" }).click();
  await dialog.getByLabel("Seu Nome").fill("Maria Silva");
  await dialog.getByRole("button", { name: "Usar assinatura" }).click();
  await expect(dialog).toBeHidden();
  await expect(spots).toHaveCount(1);

  await spots.getByRole("button", { name: "Assinar aqui" }).click();
  await dialog.getByRole("button", { name: "Usar de novo" }).click();
  await expect(page.getByText("já têm assinatura ou rubrica")).toBeVisible();

  const { pages } = await editor.download();
  expect(pages[0].images).toHaveLength(0);
  const [first, second] = pages[1].images;
  expect(first.centerX).toBeCloseTo(180 / 600, 2);
  expect(second.centerX).toBeCloseTo(440 / 600, 2);
  for (const image of [first, second]) {
    expect(image.centerY + image.height / 2).toBeCloseTo(600 / 800, 2);
  }
});

test("assinatura já criada encaixa no lugar clicado", async ({ editor, page }) => {
  await editor.goto();
  await editor.open(await createDocument([contract]));
  await expect(page.locator("[data-signature-spot]")).toHaveCount(2);
  await editor.createSignature();
  await editor.place(0.2, 0.735);

  const [{ images }] = (await editor.download()).pages;
  expect(images[0].centerX).toBeCloseTo(180 / 600, 2);
});

test("avisa quando o PDF é escaneado", async ({ editor, page }) => {
  await editor.goto();
  await editor.open(await createDocument([{ lines: [[80, 280, 200]] }]));
  await expect(page.getByText("Este PDF parece escaneado")).toBeVisible();
  await expect(page.locator("[data-signature-spot]")).toHaveCount(0);
});
