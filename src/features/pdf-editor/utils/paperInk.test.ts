import { describe, expect, it } from "vitest";
import { clearPaper } from "./paperInk";

const WIDTH = 800;
const HEIGHT = 300;

/** Foto sintética: papel que escurece da esquerda para a direita e um traço horizontal. */
function photo({ shadow, ink = 40, thickness = 8 }: Record<string, number | undefined>) {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  const top = (HEIGHT - thickness) / 2;
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const paper = 225 - ((shadow ?? 0) * x) / WIDTH;
      const isInk = y >= top && y < top + thickness && x >= 80 && x < 720;
      // A sombra também escurece a tinta.
      const value = isInk ? (ink * paper) / 225 : paper;
      data.set([value, value, value, 255], (y * WIDTH + x) * 4);
    }
  }
  clearPaper(data, WIDTH, HEIGHT);
  const alpha = (x: number, y: number) => data[(y * WIDTH + x) * 4 + 3];
  let opaque = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 16) opaque++;
  return { alpha, opaque, stroke: 640 * thickness };
}

describe("clearPaper", () => {
  it.each([0, 30, 70, 110, 140])("com sombra %i sobra só o traço", (shadow) => {
    const { alpha, opaque, stroke } = photo({ shadow });
    expect(opaque).toBe(stroke);
    for (const x of [90, 400, 710]) expect(alpha(x, HEIGHT / 2)).toBe(255);
  });

  it("não esvazia um traço grosso", () => {
    const { alpha, opaque, stroke } = photo({ shadow: 70, thickness: 60 });
    expect(opaque).toBe(stroke);
    expect(alpha(400, HEIGHT / 2)).toBe(255);
  });

  it("mantém a transparência que a imagem já tinha", () => {
    const data = new Uint8ClampedArray([0, 0, 0, 0, 255, 255, 255, 255]);
    clearPaper(data, 2, 1);
    expect([data[3], data[7]]).toEqual([0, 0]);
  });
});
