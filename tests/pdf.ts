/** PDFs de teste e leitura do resultado. Usado pelos testes unitários e pelos e2e. */
import { createCanvas } from "@napi-rs/canvas";
import {
  PDFDocument,
  StandardFonts,
  degrees,
  PDFString,
  type PDFForm,
  type PDFPage,
} from "pdf-lib";
import { getDocument, OPS, Util } from "pdfjs-dist/legacy/build/pdf.mjs";

export interface PageSpec {
  size?: [number, number];
  /** /Rotate da página */
  rotate?: number;
  cropBox?: [x: number, y: number, width: number, height: number];
}

export interface Drawing {
  /** Textos em pontos do PDF (origem embaixo, à esquerda), na página ainda sem rotação */
  texts?: [text: string, x: number, y: number, size?: number][];
  lines?: [x1: number, x2: number, y: number][];
  columns?: [x: number, y1: number, y2: number][];
  /** Linhas feitas como retângulo fino, como o Word exporta */
  bars?: [x: number, y: number, width: number][];
}

/** Uma página por desenho, para testar a busca do lugar de assinar. */
export async function createDocument(
  drawings: Drawing[],
  { size = [600, 800], rotate = 0, cropBox }: PageSpec = {}
): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const { texts = [], lines = [], columns = [], bars = [] } of drawings) {
    const page = doc.addPage(size);
    page.setRotation(degrees(rotate));
    if (cropBox) page.setCropBox(...cropBox);
    texts.forEach(([text, x, y, size = 11]) => page.drawText(text, { x, y, size, font }));
    lines.forEach(([x1, x2, y]) =>
      page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: 0.8 })
    );
    columns.forEach(([x, y1, y2]) =>
      page.drawLine({ start: { x, y: y1 }, end: { x, y: y2 }, thickness: 0.8 })
    );
    bars.forEach(([x, y, width]) => page.drawRectangle({ x, y, width, height: 0.7 }));
  }
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

/** Cada página tem o texto `<label><número>`, para saber qual é depois de reordenar. */
export async function createPdf(pages: PageSpec[] = [{}], label = "P"): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  pages.forEach(({ size = [600, 800], rotate = 0, cropBox }, index) => {
    const page = doc.addPage(size);
    page.setRotation(degrees(rotate));
    if (cropBox) page.setCropBox(...cropBox);
    page.drawText(`${label}${index + 1}`, { x: size[0] / 2, y: size[1] / 2, size: 8, font });
  });
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

/** PDF com formulário: `fill` recebe as páginas já criadas e desenha os campos. */
export async function createFormPdf(
  fill: (form: PDFForm, pages: PDFPage[], doc: PDFDocument) => void,
  specs: PageSpec[] = [{}]
): Promise<Buffer> {
  const doc = await PDFDocument.load(await createPdf(specs));
  fill(doc.getForm(), doc.getPages(), doc);
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

/** Campo de assinatura digital ainda vazio, que o pdf-lib não sabe criar. */
export function addSignatureField(doc: PDFDocument, page: PDFPage, name: string) {
  const { context } = doc;
  const field = context.register(
    context.obj({
      Type: "Annot",
      Subtype: "Widget",
      FT: "Sig",
      T: PDFString.of(name),
      Rect: [50, 50, 250, 100],
      F: 4,
      P: page.ref,
    })
  );
  page.node.addAnnot(field);
  doc.getForm().acroForm.addField(field);
}

/** Basta a entrada /Encrypt no trailer: é ela que o app e o pdf-lib procuram. */
export async function createProtectedPdf(): Promise<Buffer> {
  const plain = (await createPdf()).toString("latin1");
  const encrypted = plain.replace(/trailer\s*<</, "$&\n/Encrypt << /Filter /Standard /V 1 /R 2 >>");
  if (encrypted === plain) throw new Error("trailer não encontrado no PDF de teste");
  return Buffer.from(encrypted, "latin1");
}

/** Imita o dicionário de uma assinatura digital, que fica legível no arquivo. */
export async function createDigitallySignedPdf(): Promise<Buffer> {
  return Buffer.concat([await createPdf(), Buffer.from("\n%/ByteRange [0 1 2 3]\n")]);
}

export const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => new Uint8Array(bytes).buffer;

/** Imagem na página como o leitor a mostra: frações (0–1) a partir do canto superior esquerdo. */
export interface PlacedImage {
  centerX: number;
  centerY: number;
  width: number;
  height: number;
  /** Inclinação em graus, sentido horário */
  rotation: number;
}

export interface PageResult {
  text: string;
  width: number;
  height: number;
  images: PlacedImage[];
}

/**
 * Lê o PDF com o pdf.js, e não com o pdf-lib que o gerou: a posição conferida é a que um leitor
 * de PDF calcula, com a rotação e o recorte da página aplicados.
 */
export async function readPdf(bytes: Uint8Array): Promise<PageResult[]> {
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  const pdf = await task.promise;
  const pages: PageResult[] = [];
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number);
    const viewport = page.getViewport({ scale: 1 });
    const { fnArray, argsArray } = await page.getOperatorList();
    const images: PlacedImage[] = [];
    const stack: number[][] = [];
    let matrix: number[] = viewport.transform;
    fnArray.forEach((operator, index) => {
      if (operator === OPS.save) stack.push(matrix);
      else if (operator === OPS.restore) matrix = stack.pop() ?? viewport.transform;
      else if (operator === OPS.transform) {
        matrix = Util.transform(matrix, Array.from(argsArray[index] as ArrayLike<number>));
      } else if (operator === OPS.paintImageXObject) {
        // A imagem ocupa o quadrado unitário do sistema de coordenadas atual.
        const [a, b, c, d, e, f] = matrix;
        images.push({
          centerX: (e + (a + c) / 2) / viewport.width,
          centerY: (f + (b + d) / 2) / viewport.height,
          width: Math.hypot(a, b) / viewport.width,
          height: Math.hypot(c, d) / viewport.height,
          rotation: (Math.atan2(b, a) * 180) / Math.PI,
        });
      }
    });
    const { items } = await page.getTextContent();
    pages.push({
      text: items.map((item) => ("str" in item ? item.str : "")).join(""),
      width: viewport.width,
      height: viewport.height,
      images,
    });
  }
  await task.destroy();
  return pages;
}

export interface RenderedPage {
  /** Cor [r, g, b] num ponto, em frações (0–1) da página */
  colorAt: (x: number, y: number) => number[];
  pixels: Uint8ClampedArray;
}

/** Desenha uma página, com os campos de formulário, como um leitor de PDF a mostra. */
export async function renderPage(bytes: Uint8Array, number = 1): Promise<RenderedPage> {
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  const page = await (await task.promise).getPage(number);
  const viewport = page.getViewport({ scale: 1 });
  const canvas = createCanvas(viewport.width, viewport.height);
  await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
  const { data, width, height } = canvas
    .getContext("2d")
    .getImageData(0, 0, canvas.width, canvas.height);
  await task.destroy();
  return {
    pixels: data,
    colorAt: (x, y) => {
      const start = (Math.floor(y * height) * width + Math.floor(x * width)) * 4;
      return [...data.slice(start, start + 3)];
    },
  };
}
