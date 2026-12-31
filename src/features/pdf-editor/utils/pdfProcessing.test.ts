import type { Signature } from "@/features/pdf-editor/store/editorStore";
import { describe, expect, it } from "vitest";
import {
  createDigitallySignedPdf,
  createPdf,
  createProtectedPdf,
  readPdf,
  toArrayBuffer,
} from "../../../../tests/pdf";
import { burnSignaturesIntoPdf, inspectPdf } from "./pdfProcessing";

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const signature = (overrides: Partial<Signature> = {}): Signature => ({
  id: "a",
  type: "draw",
  content: PNG,
  x: 0.1,
  y: 0.2,
  width: 0.3,
  height: 0.1,
  page: 1,
  aspectRatio: 3,
  rotation: 0,
  ...overrides,
});

describe("burnSignaturesIntoPdf", () => {
  it.each([0, 90, 180, 270].flatMap((page) => [0, 30, -45].map((tilt) => ({ page, tilt }))))(
    "sai onde aparece na tela: página a $page°, assinatura a $tilt°",
    async ({ page, tilt }) => {
      const source = await createPdf([{ rotate: page }]);
      const output = await burnSignaturesIntoPdf(toArrayBuffer(source), [
        signature({ rotation: tilt }),
      ]);

      const [{ images, width, height }] = await readPdf(output);
      expect([width, height]).toEqual(page % 180 === 0 ? [600, 800] : [800, 600]);
      expect(images).toHaveLength(1);
      expect(images[0].centerX).toBeCloseTo(0.25, 3);
      expect(images[0].centerY).toBeCloseTo(0.25, 3);
      expect(images[0].rotation).toBeCloseTo(tilt, 2);
      if (tilt === 0) {
        expect(images[0].width).toBeCloseTo(0.3, 3);
        expect(images[0].height).toBeCloseTo(0.1, 3);
      }
    }
  );

  it.each([0, 90, 180, 270])("respeita o recorte de uma página a %i°", async (rotate) => {
    const source = await createPdf([{ rotate, cropBox: [50, 100, 400, 500] }]);
    const output = await burnSignaturesIntoPdf(toArrayBuffer(source), [signature()]);

    const [{ images }] = await readPdf(output);
    expect(images[0].centerX).toBeCloseTo(0.25, 3);
    expect(images[0].centerY).toBeCloseTo(0.25, 3);
  });

  it("põe cada assinatura na sua página e ignora página que não existe", async () => {
    const source = await createPdf([{}, {}]);
    const output = await burnSignaturesIntoPdf(toArrayBuffer(source), [
      signature({ page: 2 }),
      signature({ page: 2, x: 0.5 }),
      signature({ page: 3 }),
    ]);

    expect((await readPdf(output)).map((page) => page.images.length)).toEqual([0, 2]);
  });

  it("não altera o arquivo original", async () => {
    const source = await createPdf();
    const buffer = toArrayBuffer(source);
    await burnSignaturesIntoPdf(buffer, [signature()]);
    expect(Buffer.from(buffer).equals(source)).toBe(true);
  });
});

describe("inspectPdf", () => {
  const inspect = async (pdf: Uint8Array) => inspectPdf(toArrayBuffer(pdf));

  it("aceita um PDF comum e conta as páginas", async () => {
    expect(await inspect(await createPdf([{}, {}]))).toEqual({
      error: null,
      isSigned: false,
      pageCount: 2,
    });
  });

  it("reconhece assinatura digital existente", async () => {
    expect(await inspect(await createDigitallySignedPdf())).toMatchObject({ isSigned: true });
  });

  it("diferencia arquivo protegido de corrompido", async () => {
    expect(await inspect(await createProtectedPdf())).toEqual({ error: "protected" });
    expect(await inspect(Buffer.from("%PDF-1.4 lixo"))).toEqual({ error: "invalid" });
  });
});
