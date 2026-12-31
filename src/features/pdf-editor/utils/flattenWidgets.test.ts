import type { Signature } from "@/features/pdf-editor/store/editorStore";
import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument, PDFName, PDFNumber, PDFString, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { createFormPdf, renderPage, toArrayBuffer } from "../../../../tests/pdf";
import { flattenWidgetsUnder } from "./flattenWidgets";
import { burnSignaturesIntoPdf } from "./pdfProcessing";

const RED = [255, 0, 0];
const YELLOW = [255, 255, 0];

const redPng = () => {
  const canvas = createCanvas(8, 8);
  const context = canvas.getContext("2d");
  context.fillStyle = "red";
  context.fillRect(0, 0, 8, 8);
  return canvas.toDataURL("image/png");
};

/** No meio da página, sobre o campo "coberto". */
const signature = (overrides: Partial<Signature> = {}): Signature => ({
  id: "a",
  type: "draw",
  content: redPng(),
  x: 0.45,
  y: 0.45,
  width: 0.1,
  height: 0.1,
  page: 1,
  aspectRatio: 1,
  rotation: 0,
  ...overrides,
});

/** Dois campos de fundo opaco: "coberto", no centro da página, e "livre", no alto. */
const createForm = (rotate = 0) =>
  createFormPdf(
    (form, [page]) => {
      const options = { width: 300, height: 200, backgroundColor: rgb(1, 1, 0) };
      const covered = form.createTextField("coberto");
      covered.addToPage(page, { ...options, x: 150, y: 300 });
      const free = form.createTextField("livre");
      free.addToPage(page, { ...options, x: 150, y: 600, height: 50 });
    },
    [{ rotate }]
  );

const isHidden = (doc: PDFDocument, name: string) =>
  doc
    .getForm()
    .getTextField(name)
    .acroField.getWidgets()
    .every((widget) => (widget.getFlags() & 2) !== 0);

describe("assinar sobre campo de formulário", () => {
  it.each([0, 90, 180, 270])("o campo opaco não esconde a assinatura, a %i°", async (rotate) => {
    const source = await createForm(rotate);
    expect((await renderPage(source)).colorAt(0.5, 0.5)).toEqual(YELLOW);

    const output = await burnSignaturesIntoPdf(toArrayBuffer(source), [signature()]);
    const page = await renderPage(output);
    expect(page.colorAt(0.5, 0.5)).toEqual(RED);
    // Fora da assinatura, o fundo do campo continua lá.
    expect(page.colorAt(0.4, 0.5)).toEqual(YELLOW);
  });

  it("só o campo coberto deixa de ser editável", async () => {
    const output = await burnSignaturesIntoPdf(toArrayBuffer(await createForm()), [signature()]);
    const doc = await PDFDocument.load(output);
    expect(isHidden(doc, "coberto")).toBe(true);
    expect(isHidden(doc, "livre")).toBe(false);
  });

  it("considera a inclinação ao decidir o que está coberto", async () => {
    // Deitada, a faixa passa longe do campo do alto; em pé, chega até ele.
    const band = { x: 0.1, width: 0.8, height: 0.02, y: 0.49 };
    const covers = async (rotation: number) => {
      const output = await burnSignaturesIntoPdf(toArrayBuffer(await createForm()), [
        signature({ ...band, rotation }),
      ]);
      return isHidden(await PDFDocument.load(output), "livre");
    };
    expect(await covers(0)).toBe(false);
    expect(await covers(90)).toBe(true);
  });
});

const EVERYWHERE = [{ left: 0, bottom: 0, right: 600, top: 800 }];

describe("flattenWidgetsUnder", () => {
  it("não muda a aparência da página", async () => {
    const source = await createFormPdf((form, [page]) => {
      const name = form.createTextField("nome");
      name.setText("Maria Silva");
      name.addToPage(page, { x: 60, y: 600, width: 300, height: 40, borderWidth: 2 });
      const accepted = form.createCheckBox("aceito");
      accepted.addToPage(page, { x: 60, y: 500, width: 30, height: 30 });
      accepted.check();
      form.createCheckBox("recusado").addToPage(page, { x: 120, y: 500, width: 30, height: 30 });
    });
    const doc = await PDFDocument.load(source);
    flattenWidgetsUnder(doc.getPage(0), EVERYWHERE);

    const before = await renderPage(source);
    const after = await renderPage(await doc.save());
    expect(Buffer.compare(Buffer.from(before.pixels), Buffer.from(after.pixels))).toBe(0);
    // Garante que havia algo desenhado para comparar.
    expect(new Set(before.pixels).size).toBeGreaterThan(2);
  });

  it("campo oculto continua oculto", async () => {
    const source = await createForm();
    const doc = await PDFDocument.load(source);
    for (const field of doc.getForm().getFields()) {
      for (const widget of field.acroField.getWidgets()) {
        widget.dict.set(PDFName.of("F"), PDFNumber.of(2));
      }
    }
    flattenWidgetsUnder(doc.getPage(0), EVERYWHERE);
    expect((await renderPage(await doc.save())).colorAt(0.4, 0.5)).toEqual([255, 255, 255]);
  });

  it("campo malformado não impede de salvar, e link não é alterado", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([600, 800]);
    const { context } = doc;
    const link = context.obj({ Subtype: "Link", Rect: [0, 0, 100, 100], F: 4 });
    const broken = context.obj({ Subtype: "Widget", Rect: PDFString.of("x"), F: 4 });
    page.node.addAnnot(context.register(broken));
    page.node.addAnnot(context.register(link));

    expect(() => flattenWidgetsUnder(page, EVERYWHERE)).not.toThrow();
    expect(link.get(PDFName.of("F"))).toEqual(PDFNumber.of(4));
  });
});
