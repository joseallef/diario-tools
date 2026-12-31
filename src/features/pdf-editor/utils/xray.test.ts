import type { Signature } from "@/features/pdf-editor/store/editorStore";
import type { PDFForm, PDFPage } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { addSignatureField, createFormPdf } from "../../../../tests/pdf";
import {
  findEmptyFields,
  findUnsignedRanges,
  isAnswered,
  type EmptyField,
  type LoadedPdf,
} from "./xray";

const RECT = { x: 60, y: 600, width: 300, height: 80 };

async function scan(pdf: Buffer, isSigned = false) {
  const task = getDocument({ data: new Uint8Array(pdf), verbosity: 0 });
  // Mesma API; o react-pdf só declara os tipos a partir de outro caminho do pacote.
  const fields = await findEmptyFields((await task.promise) as unknown as LoadedPdf, isSigned);
  await task.destroy();
  return fields;
}

type Fill = (form: PDFForm, page: PDFPage) => void;

const text =
  (value?: string, setup?: (field: ReturnType<PDFForm["createTextField"]>) => void): Fill =>
  (form, page) => {
    const field = form.createTextField("campo");
    if (value) field.setText(value);
    setup?.(field);
    field.addToPage(page, RECT);
  };

const checkBox =
  ({ required = false, checked = false } = {}): Fill =>
  (form, page) => {
    const field = form.createCheckBox("campo");
    field.addToPage(page, RECT);
    if (required) field.enableRequired();
    if (checked) field.check();
  };

const radio =
  (selected?: string): Fill =>
  (form, page) => {
    const field = form.createRadioGroup("campo");
    field.addOptionToPage("sim", page, { x: 60, y: 600 });
    field.addOptionToPage("nao", page, { x: 60, y: 500 });
    if (selected) field.select(selected);
  };

const dropdown =
  (selected?: string): Fill =>
  (form, page) => {
    const field = form.createDropdown("campo");
    field.setOptions(["SP", "RJ"]);
    if (selected) field.select(selected);
    field.addToPage(page, RECT);
  };

describe("findEmptyFields", () => {
  it.each<[string, Fill, boolean]>([
    ["texto vazio", text(), true],
    ["texto só com espaços", text("   "), true],
    ["texto preenchido", text("Maria"), false],
    ["texto vazio somente leitura", text(undefined, (f) => f.enableReadOnly()), false],
    ["caixa opcional desmarcada", checkBox(), false],
    ["caixa obrigatória desmarcada", checkBox({ required: true }), true],
    ["caixa obrigatória marcada", checkBox({ required: true, checked: true }), false],
    ["opções sem escolha", radio(), true],
    ["opções com escolha", radio("nao"), false],
    ["lista sem escolha", dropdown(), true],
    ["lista com escolha", dropdown("RJ"), false],
  ])("%s", async (_, fill, isPending) => {
    const pdf = await createFormPdf((form, [page]) => fill(form, page));
    expect(await scan(pdf)).toHaveLength(isPending ? 1 : 0);
  });

  it("lista assinatura digital vazia, exceto em documento já assinado", async () => {
    const pdf = await createFormPdf((_, [page], doc) =>
      addSignatureField(doc, page, "Contratante")
    );
    expect(await scan(pdf)).toMatchObject([{ label: "Contratante", isSignature: true }]);
    expect(await scan(pdf, true)).toEqual([]);
  });

  it("um campo repetido em várias páginas aparece uma vez só, na primeira", async () => {
    const pdf = await createFormPdf(
      (form, [, second, third]) => {
        const field = form.createTextField("nome");
        field.enableRequired();
        field.addToPage(second, RECT);
        field.addToPage(third, RECT);
      },
      [{}, {}, {}]
    );
    expect(await scan(pdf)).toMatchObject([{ label: "nome", isRequired: true, page: 2 }]);
  });

  // O retângulo (60, 600)–(360, 680), numa página de 600×800, visto em cada rotação.
  it.each([
    [0, { x: 60 / 600, y: 120 / 800, width: 300 / 600, height: 80 / 800 }],
    [90, { x: 600 / 800, y: 60 / 600, width: 80 / 800, height: 300 / 600 }],
    [180, { x: 240 / 600, y: 600 / 800, width: 300 / 600, height: 80 / 800 }],
    [270, { x: 120 / 800, y: 240 / 600, width: 80 / 800, height: 300 / 600 }],
  ])("destaca o campo no lugar certo em página a %i°", async (rotate, expected) => {
    const pdf = await createFormPdf(
      (form, [page]) => form.createTextField("campo").addToPage(page, { ...RECT, borderWidth: 0 }),
      [{ rotate }]
    );
    const [field] = await scan(pdf);
    for (const side of ["x", "y", "width", "height"] as const) {
      expect(field[side], side).toBeCloseTo(expected[side], 2);
    }
  });
});

const item = (overrides: Partial<Signature>): Signature => ({
  id: "a",
  type: "draw",
  content: "",
  x: 0.4,
  y: 0.4,
  width: 0.2,
  height: 0.1,
  page: 1,
  aspectRatio: 2,
  rotation: 0,
  ...overrides,
});

describe("isAnswered", () => {
  const field: EmptyField = {
    key: "nome",
    label: "nome",
    isRequired: false,
    isSignature: false,
    page: 1,
    x: 0.3,
    y: 0.4,
    width: 0.4,
    height: 0.05,
  };

  it.each([
    ["item pequeno dentro do campo", { x: 0.35, y: 0.41, width: 0.1, height: 0.02 }, true],
    ["item maior, cobrindo o campo", { x: 0.2, y: 0.3, width: 0.6, height: 0.3 }, true],
    ["item que só encosta na borda", { x: 0.65, y: 0.44, width: 0.3, height: 0.1 }, false],
    ["item em outra página", { page: 2 }, false],
  ])("%s", (_, placement, expected) => {
    expect(isAnswered(field, [item(placement)])).toBe(expected);
  });
});

describe("findUnsignedRanges", () => {
  it("agrupa as páginas seguidas que faltam", () => {
    const items = [item({ page: 3 }), item({ page: 6, type: "text" })];
    expect(findUnsignedRanges(7, items)).toEqual([
      [1, 2],
      [4, 5],
      [7, 7],
    ]);
  });

  it("data e texto não contam como assinatura", () => {
    expect(findUnsignedRanges(1, [item({ type: "field" })])).toEqual([[1, 1]]);
    expect(findUnsignedRanges(1, [item({ type: "image" })])).toEqual([]);
  });
});
