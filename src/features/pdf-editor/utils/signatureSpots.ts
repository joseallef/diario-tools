import type { Signature } from "@/features/pdf-editor/store/editorStore";
import { isAnswered, type EmptyField, type LoadedPdf } from "@/features/pdf-editor/utils/xray";

/** A place where the document seems to ask for a signature. */
export interface SignatureSpot {
  key: string;
  /** Text that identifies it ("Contratante", "Assinatura:"); may be empty */
  label: string;
  page: number;
  /** Room for the signature, as fractions of the displayed page, like `Signature` */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SpotSearch {
  spots: SignatureSpot[];
  /** No page has text: probably a scan, where there is nothing to search */
  isScan: boolean;
}

/** Below, everything is in points of the displayed page, from its top-left corner. */
interface TextRun {
  text: string;
  left: number;
  right: number;
  baseline: number;
  size: number;
  /** Left edge of each character, to locate a stretch of underscores inside the run */
  offsets: number[];
}

interface Line {
  left: number;
  right: number;
  y: number;
}

interface Rule extends Line {
  /** The run it was typed in, when it is made of underscores */
  run?: TextRun;
  /** Text typed right before it, in the same run */
  before: string;
}

interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PageContent {
  width: number;
  height: number;
  runs: TextRun[];
  /** Horizontal lines drawn on the page */
  lines: Line[];
  images: Area[];
}

const MIN_RULE = 80;
/** Wider lines separate sections; nobody signs on them */
const MAX_RULE_FRACTION = 0.75;
const MAX_CAPTION = 70;
const SPOT_HEIGHT = 44;
const MIN_SPOT_HEIGHT = 18;

const SIGN = /\b(assinatura|assinad[oa] por|assine aqui|signature|signed by|sign here)\b/;
const ROLE =
  /\b(contratantes?|contratad[oa]s?|locador(a|es)?|locatari[oa]s?|fiador(a|es)?|testemunhas?|outorgantes?|outorgad[oa]s?|cedentes?|cessionari[oa]s?|vendedor(a|es)?|comprador(a|es)?|declarantes?|responsavel|representante|empregad[oa]|empregador(a)?|proprietari[oa]|tenant|landlord|witness|buyer|seller|lessor|lessee|contractor|client|employee|employer|borrower|lender)\b/;
/** Lines after these are for typing something else */
const OTHER_DATA =
  /\b(nome|cpf|cnpj|rg|data|local|endereco|cidade|bairro|cep|telefone|celular|e-?mail|cargo|valor|profissao|name|date|address|city|phone|title|amount)\b[^:]*:?\s*$/;
/** Under a signature line, a person's details come with a colon: "Nome:", "CPF: 000" */
const PERSON_DETAILS = /^(nome|cpf|cnpj|rg|name)\s*:/;
const NAME_LINK = /^(de|da|do|das|dos|e|of|and|van|von|del|la)$/;

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();

function looksLikeName(text: string): boolean {
  const words = text.trim().split(/\s+/);
  return (
    words.length >= 2 &&
    words.length <= 7 &&
    words.every((word) => NAME_LINK.test(word) || /^\p{Lu}[\p{L}'’.-]*$/u.test(word))
  );
}

const overlapsX = (a: { left: number; right: number }, b: { left: number; right: number }) =>
  a.left < b.right && b.left < a.right;

function findUnderscores(run: TextRun): Rule[] {
  return [...run.text.matchAll(/_(?:\s?_){7,}/g)].map((match) => {
    const end = match.index + match[0].length;
    return {
      left: run.offsets[match.index],
      right: run.offsets[end] ?? run.right,
      y: run.baseline + run.size * 0.15,
      run,
      before: run.text.slice(0, match.index).replace(/^.*_/, ""),
    };
  });
}

/** Text under the line, closest row first. */
function findCaptions(rule: Rule, runs: TextRun[]): TextRun[] {
  return runs
    .filter(
      (run) =>
        run !== rule.run &&
        overlapsX(run, rule) &&
        run.baseline - run.size * 0.8 > rule.y - 3 &&
        run.baseline - run.size < rule.y + 26
    )
    .sort((a, b) => a.baseline - b.baseline);
}

function isForSigning(rule: Rule, before: string, captions: TextRun[]): boolean {
  const lead = plain(before);
  if (SIGN.test(lead)) return true;
  if (OTHER_DATA.test(lead)) return false;

  const short = captions.filter((run) => run.text.length <= MAX_CAPTION);
  if (short.some((run) => SIGN.test(plain(run.text)) || ROLE.test(plain(run.text)))) return true;

  const [closest] = short;
  if (!closest || closest !== captions[0]) return false;
  const center = (closest.left + closest.right) / 2;
  const isUnderTheLine =
    center > rule.left &&
    center < rule.right &&
    closest.right - closest.left <= (rule.right - rule.left) * 1.15;
  return (
    PERSON_DETAILS.test(plain(closest.text)) || (isUnderTheLine && looksLikeName(closest.text))
  );
}

/** Room above `bottom`, up to the closest text. */
function measureRoom(area: Omit<Area, "top">, runs: TextRun[], own?: TextRun): number {
  const ceiling = Math.max(
    0,
    ...runs
      .filter((run) => run !== own && overlapsX(run, area) && run.baseline < area.bottom)
      .map((run) => run.baseline + 2)
  );
  return Math.min(area.bottom - ceiling, SPOT_HEIGHT);
}

/** Finds where one page asks for a signature. */
export function findSpotsInPage({ width, height, runs, lines, images }: PageContent) {
  const found: (Area & { label: string })[] = [];
  const used = new Set<TextRun>();

  const typed = runs.flatMap(findUnderscores);
  const drawn = lines
    .filter((line) => !typed.some((rule) => overlapsX(rule, line) && Math.abs(rule.y - line.y) < 6))
    .map((line) => ({ ...line, before: "" }));

  for (const rule of [...typed, ...drawn] as Rule[]) {
    const length = rule.right - rule.left;
    if (length < MIN_RULE || length > width * MAX_RULE_FRACTION) continue;

    const neighbor = runs.find(
      (run) =>
        run !== rule.run &&
        Math.abs(run.baseline - rule.y) < 8 &&
        run.right <= rule.left + 2 &&
        rule.left - run.right < 20
    );
    const before = rule.before.trim() || neighbor?.text || "";
    const captions = findCaptions(rule, runs);
    if (!isForSigning(rule, before, captions)) continue;

    // Something already typed on the line, or a table row
    const room = measureRoom({ ...rule, bottom: rule.y }, runs, rule.run);
    if (room < 12) continue;

    const caption = captions.find((run) => run.text.length <= MAX_CAPTION);
    if (rule.run) used.add(rule.run);
    if (neighbor) used.add(neighbor);
    captions.forEach((run) => used.add(run));
    found.push({
      left: rule.left,
      right: rule.right,
      top: rule.y - Math.max(room, MIN_SPOT_HEIGHT),
      bottom: rule.y,
      label: SIGN.test(plain(before)) || !caption ? before : caption.text,
    });
  }

  // "Assinatura:" followed by blank space, with no line at all
  for (const run of runs) {
    if (
      used.has(run) ||
      !/^(assinatura|assinad[oa] por|signature|signed by)\b.*:$/.test(plain(run.text))
    )
      continue;
    if (run.text.length > 45) continue;
    const left = run.right + 6;
    const next = runs.filter(
      (other) => Math.abs(other.baseline - run.baseline) < run.size && other.left > run.right
    );
    const right = Math.min(left + 180, width - 24, ...next.map((other) => other.left - 6));
    if (right - left < MIN_RULE) continue;
    const bottom = run.baseline + 4;
    const room = measureRoom({ left, right, bottom }, runs);
    found.push({
      left,
      right,
      top: bottom - Math.max(room, MIN_SPOT_HEIGHT),
      bottom,
      label: run.text,
    });
  }

  return found
    .filter((spot, index) => {
      const x = (spot.left + spot.right) / 2;
      const y = (spot.top + spot.bottom) / 2;
      const covers = (area: Area) =>
        x > area.left && x < area.right && y > area.top && y < area.bottom;
      // A picture there is a signature already placed; one as big as the page is a background.
      const isSigned = images.some(
        (image) =>
          covers(image) &&
          (image.right - image.left) * (image.bottom - image.top) < (width * height) / 2
      );
      return !isSigned && !found.slice(0, index).some(covers);
    })
    .map((spot) => ({
      label: spot.label
        .replace(/[_\s]+/g, " ")
        .replace(/[\s:]+$/, "")
        .trim(),
      x: spot.left / width,
      y: Math.max(spot.top, 0) / height,
      width: (spot.right - spot.left) / width,
      height: (spot.bottom - Math.max(spot.top, 0)) / height,
    }));
}

type Matrix = number[];

const multiply = (m: Matrix, n: ArrayLike<number>): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

function transformArea(m: Matrix, x1: number, y1: number, x2: number, y2: number): Area {
  const xs = [x1, x2].flatMap((x) => [y1, y2].map((y) => m[0] * x + m[2] * y + m[4]));
  const ys = [x1, x2].flatMap((x) => [y1, y2].map((y) => m[1] * x + m[3] * y + m[5]));
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  };
}

interface TextPiece {
  str: string;
  transform: number[];
  width: number;
}

/** Joins the loose pieces a PDF stores into runs of text; a wide gap starts another run. */
export function joinText(pieces: TextPiece[], viewportTransform: Matrix): TextRun[] {
  const placed = pieces
    .filter((piece) => piece.str.trim())
    .map((piece) => {
      const m = multiply(viewportTransform, piece.transform);
      return { ...piece, m, size: Math.hypot(m[2], m[3]) };
    })
    // Only text that reads left to right on the screen
    .filter(({ m, size }) => size > 0 && m[0] > 0 && Math.abs(m[1]) < m[0] * 0.05)
    .sort((a, b) => a.m[5] - b.m[5] || a.m[4] - b.m[4]);

  const rows: (typeof placed)[] = [];
  for (const piece of placed) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0].m[5] - piece.m[5]) < piece.size * 0.3) row.push(piece);
    else rows.push([piece]);
  }

  const runs: TextRun[] = [];
  for (const row of rows) {
    let run: TextRun | null = null;
    for (const piece of row.sort((a, b) => a.m[4] - b.m[4])) {
      const left = piece.m[4];
      const step = piece.width / piece.str.length;
      const offsets = Array.from(piece.str, (_, i) => left + step * i);
      const gap: number = run ? left - run.right : Infinity;
      if (!run || gap > piece.size * 1.5) {
        run = {
          text: piece.str,
          left,
          right: left + piece.width,
          baseline: piece.m[5],
          size: piece.size,
          offsets,
        };
        runs.push(run);
        continue;
      }
      if (gap > piece.size * 0.15) {
        run.text += " ";
        run.offsets.push(run.right);
      }
      run.text += piece.str;
      run.offsets.push(...offsets);
      run.right = left + piece.width;
    }
  }
  return runs;
}

/** The pdf.js operator codes used here; passed in so this file doesn't load the library. */
export interface PdfOperators {
  save: number;
  restore: number;
  transform: number;
  constructPath: number;
  endPath: number;
  paintFormXObjectBegin: number;
  paintFormXObjectEnd: number;
  paintImageXObject: number;
  paintInlineImageXObject: number;
}

/** pdf.js path commands and how many numbers follow each: move, line, curve, close */
const PATH_ARGUMENTS = [2, 2, 6, 0];

/** Boxes of the separate strokes inside one path, in the path's own coordinates. */
function splitPath(path: ArrayLike<number>): [number, number, number, number][] {
  const boxes: [number, number, number, number][] = [];
  for (let i = 0; i < path.length; ) {
    const command = path[i++];
    const count = PATH_ARGUMENTS[command];
    if (count === undefined) break;
    if (command === 0) boxes.push([Infinity, Infinity, -Infinity, -Infinity]);
    const box = boxes.at(-1);
    for (let j = 0; j < count; j += 2) {
      if (!box) break;
      box[0] = Math.min(box[0], path[i + j]);
      box[1] = Math.min(box[1], path[i + j + 1]);
      box[2] = Math.max(box[2], path[i + j]);
      box[3] = Math.max(box[3], path[i + j + 1]);
    }
    i += count;
  }
  return boxes;
}

/** Borders of a table: they meet a vertical line, or repeat right above or below. */
function isTableBorder(line: Line, lines: Line[], verticals: Area[]): boolean {
  const TOUCH = 3;
  return (
    verticals.some(
      (vertical) =>
        vertical.right > line.left - TOUCH &&
        vertical.left < line.right + TOUCH &&
        vertical.top < line.y + TOUCH &&
        vertical.bottom > line.y - TOUCH
    ) ||
    lines.some((other) => {
      const distance = Math.abs(other.y - line.y);
      return (
        distance > TOUCH &&
        distance < 30 &&
        Math.abs(other.left - line.left) < TOUCH &&
        Math.abs(other.right - line.right) < TOUCH
      );
    })
  );
}

export function readDrawings(
  { fnArray, argsArray }: { fnArray: number[]; argsArray: unknown[] },
  viewportTransform: Matrix,
  ops: PdfOperators
): Pick<PageContent, "lines" | "images"> {
  const lines: Line[] = [];
  const verticals: Area[] = [];
  const images: Area[] = [];
  const stack: Matrix[] = [];
  let matrix = viewportTransform;

  fnArray.forEach((operator, index) => {
    const args = argsArray[index] as unknown[] | null;
    switch (operator) {
      case ops.save:
        stack.push(matrix);
        break;
      case ops.restore:
      case ops.paintFormXObjectEnd:
        matrix = stack.pop() ?? viewportTransform;
        break;
      case ops.transform:
        matrix = multiply(matrix, args as number[]);
        break;
      case ops.paintFormXObjectBegin:
        stack.push(matrix);
        if (args?.[0]) matrix = multiply(matrix, args[0] as ArrayLike<number>);
        break;
      case ops.paintImageXObject:
      case ops.paintInlineImageXObject:
        // An image fills the unit square of the current coordinates.
        images.push(transformArea(matrix, 0, 0, 1, 1));
        break;
      case ops.constructPath: {
        const [paint, data] = (args ?? []) as [number, [ArrayLike<number> | null] | undefined];
        const path = data?.[0];
        // endPath only delimits a clipping area: nothing is painted
        if (paint === ops.endPath || typeof path?.length !== "number") break;
        for (const box of splitPath(path)) {
          const area = transformArea(matrix, ...box);
          if (area.bottom - area.top < 3 && area.right - area.left >= MIN_RULE) {
            lines.push({ left: area.left, right: area.right, y: area.bottom });
          } else if (area.right - area.left < 3 && area.bottom - area.top > 6) {
            verticals.push(area);
          }
        }
        break;
      }
    }
  });
  return { lines: lines.filter((line) => !isTableBorder(line, lines, verticals)), images };
}

const mayAskForSignature = (runs: TextRun[]) =>
  runs.some((run) => {
    if (run.text.length > MAX_CAPTION * 2) return false;
    const text = plain(run.text);
    return /_{8}/.test(text) || SIGN.test(text) || ROLE.test(text);
  });

/**
 * Searches the document's text and lines for places to sign. It suggests, it doesn't know:
 * the person confirms each one. `isCurrent` stops the search when the document changes.
 */
export async function findSignatureSpots(
  pdf: LoadedPdf,
  ops: PdfOperators,
  isCurrent: () => boolean = () => true
): Promise<SpotSearch> {
  const spots: SignatureSpot[] = [];
  let isScan = true;
  for (let number = 1; number <= pdf.numPages && isCurrent(); number++) {
    const page = await pdf.getPage(number);
    const { width, height, transform } = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    const runs = joinText(
      items.filter((item) => "str" in item),
      transform
    );
    if (runs.length > 0) isScan = false;
    // Reading drawings is slow. The last page counts even with no hint: a line over a name.
    if (!mayAskForSignature(runs) && !(number === pdf.numPages && runs.length > 0)) continue;

    // annotationMode 0: form fields have their own check in the X-ray
    const drawings = readDrawings(
      await page.getOperatorList({ annotationMode: 0 }),
      transform,
      ops
    );
    findSpotsInPage({ width, height, runs, ...drawings }).forEach((spot, index) =>
      spots.push({ ...spot, key: `spot-${number}-${index}`, page: number })
    );
  }
  return { spots, isScan };
}

/** Signature fields of a form are places to sign too, unless a line was already found there. */
export function addSignatureFields(search: SpotSearch, fields: EmptyField[]): SpotSearch {
  const extra = fields
    .filter((field) => field.isSignature && !isAnswered(field, search.spots))
    .map(({ key, label, page, x, y, width, height }) => ({
      key: `spot-${key}`,
      label,
      page,
      x,
      y,
      width,
      height,
    }));
  const spots = [...search.spots, ...extra].sort((a, b) => a.page - b.page || a.y - b.y);
  return { ...search, spots };
}

/**
 * Size and place of a signature inside a spot: as large as fits, centered, resting on the line.
 * `page` can be in any unit; only its proportion matters.
 */
export function fitToSpot(
  spot: Pick<SignatureSpot, "x" | "y" | "width" | "height">,
  aspectRatio: number,
  page: { width: number; height: number }
): Pick<Signature, "x" | "y" | "width" | "height"> {
  const ratio = (aspectRatio * page.height) / page.width;
  const height = Math.min(spot.height, spot.width / ratio);
  const width = height * ratio;
  return {
    x: spot.x + (spot.width - width) / 2,
    y: spot.y + spot.height - height,
    width,
    height,
  };
}
