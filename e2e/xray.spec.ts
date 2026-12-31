import { rgb } from "pdf-lib";
import { createFormPdf, createPdf } from "../tests/pdf";
import { expect, test } from "./editor-page";

test("Raio-X mostra o que falta e dá baixa conforme a pessoa assina", async ({ editor, page }) => {
  await editor.goto();
  await editor.open(await createPdf([{}, {}, {}]));
  const status = page.getByRole("status").filter({ hasText: /pendente|conferir/ });
  await expect(status).toHaveText("1 ponto para conferir");
  await expect(page.getByText(/^3 de 3 páginas ainda não têm assinatura/)).toBeVisible();

  await editor.createSignature();
  await editor.place(0.35, 0.4);
  await expect(page.getByText(/^2 de 3 páginas ainda não têm assinatura/)).toBeVisible();

  await page.getByRole("button", { name: "Págs. 2 a 3" }).click();
  await expect(page.getByText("Página 2 de 3")).toBeVisible();

  await page.getByRole("button", { name: "Anterior" }).click();
  await editor.items.focus();
  await page.getByRole("button", { name: "Aplicar em todas as páginas" }).click();
  await expect(status).toHaveText("Nada pendente");
});

test("campo vazio: o atalho leva até ele, e escrever em cima resolve", async ({ editor, page }) => {
  const pdf = await createFormPdf(
    (form, [, second]) => {
      const name = form.createTextField("Nome completo");
      name.enableRequired();
      name.addToPage(second, {
        x: 150,
        y: 380,
        width: 300,
        height: 40,
        backgroundColor: rgb(1, 1, 0),
      });
    },
    [{}, {}]
  );
  await editor.goto();
  await editor.open(pdf);

  const shortcut = page.getByRole("button", { name: "Nome completo (obrigatório) · Pág. 2" });
  await shortcut.click();
  await expect(page.getByText("Página 2 de 2")).toBeVisible();
  await expect(page.locator("[data-xray-field]")).toBeInViewport();

  await page.getByRole("button", { name: "Campos" }).click();
  const dialog = page.getByRole("dialog", { name: "Inserir campo" });
  await dialog.getByLabel("Texto ou nome").fill("Maria Silva");
  await dialog.getByLabel("Texto ou nome").press("Enter");
  await expect(dialog).toBeHidden();
  await editor.place(0.5, 0.5);

  await expect(shortcut).toBeHidden();
  await expect(page.getByText("Nenhum campo de formulário vazio.")).toBeVisible();
  // Texto não é assinatura: as duas páginas continuam pendentes.
  await expect(page.getByText(/^2 de 2 páginas ainda não têm assinatura/)).toBeVisible();
  expect((await editor.download()).pages[1].images).toHaveLength(1);
});
