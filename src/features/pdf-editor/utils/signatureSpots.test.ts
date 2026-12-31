import { concatTransformationMatrix, degrees, PDFDocument } from "pdf-lib";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { createDocument, createPdf, type Drawing, type PageSpec } from "../../../../tests/pdf";
import {
  addSignatureFields,
  findSignatureSpots,
  fitToSpot,
  type SignatureSpot,
} from "./signatureSpots";
import type { EmptyField, LoadedPdf } from "./xray";

async function searchIn(bytes: Uint8Array, isCurrent?: () => boolean) {
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  const pdf = (await task.promise) as unknown as LoadedPdf;
  const result = await findSignatureSpots(pdf, OPS, isCurrent);
  await task.destroy();
  return result;
}

const search = async (drawing: Drawing, page?: PageSpec) =>
  (await searchIn(await createDocument([drawing], page))).spots;

const labels = (spots: SignatureSpot[]) => spots.map((spot) => spot.label);

describe("findSignatureSpots", () => {
  it("acha a linha desenhada acima do papel de quem assina", async () => {
    const [spot, ...others] = await search({
      texts: [["CONTRATANTE", 130, 186]],
      lines: [[80, 280, 200]],
    });
    expect(others).toHaveLength(0);
    expect(spot).toMatchObject({ label: "CONTRATANTE", page: 1 });
    expect(spot.x).toBeCloseTo(80 / 600, 2);
    expect(spot.width).toBeCloseTo(200 / 600, 2);
    expect(spot.y + spot.height).toBeCloseTo(600 / 800, 2);
  });

  it("acha linhas lado a lado, feitas de retângulo fino", async () => {
    const spots = await search({
      texts: [
        ["Locador", 150, 186],
        ["Locatário", 420, 186],
      ],
      bars: [
        [80, 200, 200],
        [340, 200, 200],
      ],
    });
    expect(labels(spots).sort()).toEqual(["Locador", "Locatário"]);
  });

  it("acha a linha de sublinhados, junto do rótulo ou acima dele", async () => {
    const beside = await search({ texts: [[`Assinatura: ${"_".repeat(30)}`, 60, 300]] });
    expect(labels(beside)).toEqual(["Assinatura"]);
    expect(beside[0].x * 600).toBeGreaterThan(110);

    const above = await search({
      texts: [
        ["_".repeat(35), 60, 300],
        ["Testemunha 1", 60, 286],
      ],
    });
    expect(labels(above)).toEqual(["Testemunha 1"]);
  });

  it("acha a linha sobre o nome de uma pessoa na última página", async () => {
    const drawing = {
      texts: [["Maria da Silva Souza", 125, 186]],
      lines: [[80, 280, 200]],
    } satisfies Drawing;
    expect(labels(await search(drawing))).toEqual(["Maria da Silva Souza"]);
  });

  it("acha o rótulo seguido de espaço em branco, em português e em inglês", async () => {
    expect(labels(await search({ texts: [["Assinado por:", 60, 300]] }))).toEqual(["Assinado por"]);
    expect(labels(await search({ texts: [["Signature:", 60, 300]] }))).toEqual(["Signature"]);
  });

  it("não sugere lugar no corpo do texto", async () => {
    expect(
      await search({
        texts: [
          ["A assinatura deste contrato pelo CONTRATANTE implica a aceitação dos termos.", 60, 500],
          ["O contratado declara que leu e concorda com a assinatura digital.", 60, 480],
        ],
        lines: [[60, 540, 520]],
      })
    ).toEqual([]);
  });

  it("não sugere linhas de outros dados", async () => {
    expect(
      await search({
        texts: [
          [`Nome: ${"_".repeat(30)}`, 60, 400],
          [`CPF: ${"_".repeat(30)}`, 60, 370],
          [`Data: ${"_".repeat(30)}`, 60, 340],
        ],
      })
    ).toEqual([]);
  });

  it("não sugere borda de tabela, com ou sem colunas", async () => {
    const texts: Drawing["texts"] = [["Maria Silva", 130, 186]];
    expect(await search({ texts, lines: [[80, 280, 200]], columns: [[80, 180, 200]] })).toEqual([]);
    expect(
      await search({
        texts,
        lines: [
          [80, 280, 200],
          [80, 280, 180],
        ],
      })
    ).toEqual([]);
  });

  it("não sugere linha de tabela que já tem texto em cima", async () => {
    expect(
      await search({
        texts: [
          ["Aluguel mensal", 90, 204],
          ["Contratante", 90, 186],
        ],
        lines: [[80, 280, 200]],
      })
    ).toEqual([]);
  });

  it.each([90, 180, 270])(
    "usa a página como aparece na tela: a %i°, texto de lado não conta",
    async (rotate) => {
      const drawing = {
        texts: [["CONTRATANTE", 130, 186]],
        lines: [[80, 280, 200]],
      } satisfies Drawing;
      expect(await search(drawing, { rotate })).toEqual([]);
    }
  );

  it("acha na página girada cujo conteúdo aparece de pé", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([600, 800]);
    page.setRotation(degrees(90));
    page.pushOperators(concatTransformationMatrix(0, 1, -1, 0, 600, 0));
    page.drawText("CONTRATANTE", { x: 130, y: 186, size: 11 });
    page.drawLine({ start: { x: 80, y: 200 }, end: { x: 280, y: 200 } });

    const [spot] = (await searchIn(await doc.save())).spots;
    expect(spot.x).toBeCloseTo(80 / 800, 2);
    expect(spot.width).toBeCloseTo(200 / 800, 2);
    expect(spot.y + spot.height).toBeCloseTo(400 / 600, 2);
  });

  it("acha a linha que está dentro de um bloco reaproveitado (form XObject)", async () => {
    const inner = await PDFDocument.load(
      await createDocument([{ texts: [["CONTRATANTE", 130, 186]], lines: [[80, 280, 200]] }])
    );
    const doc = await PDFDocument.create();
    const block = await doc.embedPage(inner.getPage(0));
    doc.addPage([600, 800]).drawPage(block, { x: 0, y: 0, xScale: 0.5, yScale: 0.5 });

    const [spot] = (await searchIn(await doc.save())).spots;
    expect(spot.x).toBeCloseTo(40 / 600, 2);
    expect(spot.y + spot.height).toBeCloseTo(700 / 800, 2);
  });

  it("não sugere onde já há uma imagem de assinatura, mas ignora imagem de fundo", async () => {
    const pixel =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const withImage = async (x: number, y: number, width: number, height: number) => {
      const doc = await PDFDocument.load(
        await createDocument([{ texts: [["CONTRATANTE", 130, 186]], lines: [[80, 280, 200]] }])
      );
      doc.getPage(0).drawImage(await doc.embedPng(pixel), { x, y, width, height });
      return (await searchIn(await doc.save())).spots;
    };
    expect(await withImage(100, 200, 150, 40)).toEqual([]);
    expect(await withImage(0, 0, 600, 800)).toHaveLength(1);
  });

  it("junta o rótulo à linha desenhada ao lado e as palavras soltas do texto", async () => {
    const spots = await search({
      texts: [
        ["Assinatura", 60, 300],
        ["do", 116, 300],
        ["cliente", 131, 300],
      ],
      lines: [[172, 400, 298]],
    });
    expect(labels(spots)).toEqual(["Assinatura do cliente"]);
    expect(spots[0].x).toBeCloseTo(172 / 600, 2);

    const other = await search({ texts: [["Endereço", 60, 300]], lines: [[112, 400, 298]] });
    expect(other).toEqual([]);
  });

  it("limita o espaço em branco ao que vem depois na mesma linha", async () => {
    const [spot] = await search({
      texts: [
        ["Assinatura:", 60, 300],
        ["Data:", 260, 300],
      ],
    });
    expect((spot.x + spot.width) * 600).toBeLessThan(260);
    expect(
      await search({
        texts: [
          ["Assinatura:", 60, 300],
          ["Maria Silva", 125, 300],
        ],
      })
    ).toEqual([]);
  });

  it("desconta o recorte da página", async () => {
    const [spot] = await search(
      { texts: [["CONTRATANTE", 130, 186]], lines: [[80, 280, 200]] },
      { cropBox: [50, 100, 500, 600] }
    );
    expect(spot.x).toBeCloseTo(30 / 500, 2);
    expect(spot.y + spot.height).toBeCloseTo(500 / 600, 2);
  });

  it("informa a página e reconhece documento sem texto", async () => {
    const signing = { texts: [["Assinatura:", 60, 300]] } satisfies Drawing;
    const { spots, isScan } = await searchIn(await createDocument([{}, signing, {}]));
    expect(spots.map((spot) => spot.page)).toEqual([2]);
    expect(isScan).toBe(false);

    expect(await searchIn(await createDocument([{ lines: [[80, 280, 200]] }]))).toEqual({
      spots: [],
      isScan: true,
    });
    expect((await searchIn(await createPdf())).isScan).toBe(false);
  });

  it("para quando o documento muda", async () => {
    const bytes = await createDocument([{ texts: [["Assinatura:", 60, 300]] }]);
    expect((await searchIn(bytes, () => false)).spots).toEqual([]);
  });
});

describe("addSignatureFields", () => {
  const field: EmptyField = {
    key: "f1",
    label: "Assinatura do cliente",
    isRequired: false,
    isSignature: true,
    page: 1,
    x: 0.1,
    y: 0.5,
    width: 0.3,
    height: 0.05,
  };

  it("inclui o campo de assinatura, sem repetir a linha já achada", () => {
    const empty = { spots: [], isScan: false };
    const { spots } = addSignatureFields(empty, [
      field,
      { ...field, key: "f2", isSignature: false },
    ]);
    expect(labels(spots)).toEqual(["Assinatura do cliente"]);
    expect(addSignatureFields({ spots, isScan: false }, [field]).spots).toHaveLength(1);
  });
});

describe("fitToSpot", () => {
  const spot = { x: 0.1, y: 0.5, width: 0.4, height: 0.05 };
  const page = { width: 600, height: 800 };

  it.each([0.5, 3, 20])("cabe, centraliza e apoia na linha (proporção %d)", (aspectRatio) => {
    const placed = fitToSpot(spot, aspectRatio, page);
    expect((placed.width * page.width) / (placed.height * page.height)).toBeCloseTo(aspectRatio);
    expect(placed.width).toBeLessThanOrEqual(spot.width + 1e-9);
    expect(placed.height).toBeLessThanOrEqual(spot.height + 1e-9);
    expect(placed.x + placed.width / 2).toBeCloseTo(0.3);
    expect(placed.y + placed.height).toBeCloseTo(0.55);
  });
});
