import { describe, expect, it } from "vitest";
import { createPdf, readPdf, toArrayBuffer } from "../../../../tests/pdf";
import { organizePdf, type PageItem } from "./organizePdf";

const item = (source: number, page: number, turn = 0): PageItem => ({
  key: `${source}-${page}`,
  source,
  page,
  turn,
});

describe("organizePdf", () => {
  it("junta arquivos, reordena e exclui páginas", async () => {
    const first = toArrayBuffer(await createPdf([{}, {}, {}], "A"));
    const second = toArrayBuffer(await createPdf([{}, {}], "B"));

    const output = await organizePdf(
      [first, second],
      [item(1, 1), item(0, 2), item(1, 0), item(0, 0)]
    );

    expect((await readPdf(output)).map((page) => page.text)).toEqual(["B2", "A3", "B1", "A1"]);
  });

  it("soma o giro à rotação que a página já tinha", async () => {
    const source = toArrayBuffer(await createPdf([{ rotate: 90 }, { rotate: 270 }, {}]));
    const output = await organizePdf([source], [item(0, 0, 90), item(0, 1, 180), item(0, 2)]);

    // 180° mantém 600×800; 90° e 270° deitam a página.
    expect((await readPdf(output)).map(({ width, height }) => [width, height])).toEqual([
      [600, 800],
      [800, 600],
      [600, 800],
    ]);
  });
});
