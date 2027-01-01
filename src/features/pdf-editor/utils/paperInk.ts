/**
 * Separates the ink from the paper in a photo. The paper's brightness is estimated region by
 * region, so a shadow across the photo isn't taken for ink.
 */

const TILES_ON_LONG_SIDE = 24;

/** Applies `pick` (max or min) over each value and its eight neighbours. */
function spread(values: number[], columns: number, pick: (...v: number[]) => number): number[] {
  const rows = values.length / columns;
  return values.map((_, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const around: number[] = [];
    for (let y = Math.max(row - 1, 0); y <= Math.min(row + 1, rows - 1); y++) {
      for (let x = Math.max(column - 1, 0); x <= Math.min(column + 1, columns - 1); x++) {
        around.push(values[y * columns + x]);
      }
    }
    return pick(...around);
  });
}

/** Brightness that 10% of the histogram's pixels reach or pass. */
function brightTenth(histogram: number[], count: number): number {
  let level = 255;
  for (let seen = 0; level > 0; level--) {
    seen += histogram[level];
    if (seen >= count / 10) break;
  }
  return level;
}

/** Makes the paper in RGBA pixels transparent, keeping the ink. Changes only the alpha. */
export function clearPaper(data: Uint8ClampedArray, width: number, height: number): void {
  const luma = (i: number) => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  const tile = Math.max(8, Math.ceil(Math.max(width, height) / TILES_ON_LONG_SIDE));
  const columns = Math.ceil(width / tile);
  const rows = Math.ceil(height / tile);

  const overall = new Array<number>(256).fill(0);
  const levels: number[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const histogram = new Array<number>(256).fill(0);
      let count = 0;
      for (let y = row * tile; y < Math.min((row + 1) * tile, height); y++) {
        for (let x = column * tile; x < Math.min((column + 1) * tile, width); x++) {
          const level = Math.round(luma((y * width + x) * 4));
          histogram[level]++;
          overall[level]++;
          count++;
        }
      }
      levels.push(brightTenth(histogram, count));
    }
  }

  // A tile covered by ink takes the paper around it (max, then min to keep the shadow's shape).
  // The floor keeps a large dark area from passing for shaded paper.
  const floor = brightTenth(overall, width * height) * 0.35;
  const paper = spread(spread(levels, columns, Math.max), columns, Math.min).map((level) =>
    Math.max(level, floor)
  );

  /** The two tiles around a pixel, and how far it is from the first towards the second. */
  const between = (pixel: number, tiles: number) => {
    const at = Math.min(Math.max((pixel + 0.5) / tile - 0.5, 0), tiles - 1);
    const first = Math.floor(at);
    return [first, Math.min(first + 1, tiles - 1), at - first] as const;
  };

  for (let y = 0; y < height; y++) {
    const [top, bottom, down] = between(y, rows);
    for (let x = 0; x < width; x++) {
      const [left, right, across] = between(x, columns);
      const upper =
        paper[top * columns + left] * (1 - across) + paper[top * columns + right] * across;
      const lower =
        paper[bottom * columns + left] * (1 - across) + paper[bottom * columns + right] * across;
      const local = upper * (1 - down) + lower * down;
      const i = (y * width + x) * 4;
      const ink = Math.min(1, Math.max(0, (local * 0.8 - luma(i)) / Math.max(local * 0.2, 1)));
      data[i + 3] = Math.round(data[i + 3] * ink);
    }
  }
}
