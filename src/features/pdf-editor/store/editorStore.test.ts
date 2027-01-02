import { beforeEach, describe, expect, it } from "vitest";
import {
  computeDefaultNormSize,
  fitToPage,
  hasUnsavedWork,
  useEditorStore,
  type Signature,
} from "./editorStore";

const PORTRAIT = { width: 600, height: 800 };
const LANDSCAPE = { width: 800, height: 600 };

const signature: Signature = {
  id: "a",
  type: "draw",
  content: "png",
  x: 0.1,
  y: 0.2,
  width: 0.3,
  height: 0.1,
  page: 1,
  aspectRatio: 2.25,
  rotation: 10,
};

const store = () => useEditorStore.getState();

beforeEach(() => store().reset());

describe("editorStore", () => {
  it("posicionar uma assinatura a seleciona e encerra o posicionamento", () => {
    store().setPendingSignature({ content: "png", type: "draw", aspectRatio: 2 });
    store().addSignature(signature);
    expect(store()).toMatchObject({ selectedSignatureId: "a", pendingSignature: null });
  });

  it("abrir outro arquivo descarta as assinaturas do anterior", () => {
    store().addSignature(signature);
    store().setFile(new File([], "b.pdf"), new ArrayBuffer(1), false);
    expect(store()).toMatchObject({ signatures: [], selectedSignatureId: null, currentPage: 1 });
  });

  it("remover só limpa a seleção se for a assinatura selecionada", () => {
    store().addSignature(signature);
    store().addSignature({ ...signature, id: "b" });
    store().removeSignature("a");
    expect(store().selectedSignatureId).toBe("b");
    store().removeSignature("b");
    expect(store()).toMatchObject({ signatures: [], selectedSignatureId: null });
  });

  it("aplicar em todas as páginas copia uma vez só, mesmo repetindo", () => {
    store().addSignature(signature);
    const sizes = [PORTRAIT, LANDSCAPE, PORTRAIT];
    store().applyToAllPages("a", sizes);
    store().applyToAllPages("a", sizes);

    const { signatures } = store();
    expect(signatures.map((s) => s.page)).toEqual([1, 2, 3]);
    expect(new Set(signatures.map((s) => s.id)).size).toBe(3);
    expect(signatures[2]).toMatchObject({ x: 0.1, y: 0.2, width: 0.3, height: 0.1, rotation: 10 });
  });

  it("reorganizar troca o documento e permite baixar sem assinatura", () => {
    store().replaceDocument(new ArrayBuffer(1), [], true);
    expect(store()).toMatchObject({ isReorganized: true, isDigitallySigned: true, currentPage: 1 });
  });
});

describe("fitToPage", () => {
  it("mantém o tamanho impresso em página de outro formato", () => {
    const placed = fitToPage(signature, PORTRAIT, LANDSCAPE);
    expect(placed.width * LANDSCAPE.width).toBeCloseTo(signature.width * PORTRAIT.width);
    expect(placed.height * LANDSCAPE.height).toBeCloseTo(signature.height * PORTRAIT.height);
  });

  it("o que está no canto continua no canto", () => {
    const corner = { x: 0.7, y: 0.9, width: 0.3, height: 0.1 };
    const placed = fitToPage(corner, PORTRAIT, LANDSCAPE);
    expect(placed.x + placed.width).toBeCloseTo(1);
    expect(placed.y + placed.height).toBeCloseTo(1);
  });

  it("encolhe, sem deformar, o que não cabe na página menor", () => {
    const wide = { x: 0, y: 0, width: 0.9, height: 0.2 };
    const placed = fitToPage(wide, LANDSCAPE, { width: 300, height: 400 });
    expect(placed.width).toBeCloseTo(0.95);
    const ratio = (placed.width * 300) / (placed.height * 400);
    expect(ratio).toBeCloseTo((0.9 * 800) / (0.2 * 600));
  });
});

describe("computeDefaultNormSize", () => {
  it.each([
    { name: "larga", ratio: 4, type: "draw" as const },
    { name: "alta", ratio: 0.5, type: "draw" as const },
    { name: "campo curto", ratio: 5, type: "field" as const },
    { name: "campo muito longo", ratio: 80, type: "field" as const },
  ])("cabe na página e não deforma: $name", ({ ratio, type }) => {
    const { width, height } = computeDefaultNormSize(ratio, 600, 800, type);
    expect((width * 600) / (height * 800)).toBeCloseTo(ratio);
    expect(width).toBeLessThanOrEqual(0.9);
    expect(height).toBeLessThanOrEqual(0.18);
  });
});

describe("trabalho não baixado", () => {
  const unsaved = () => hasUnsavedWork(useEditorStore.getState());
  const open = () =>
    useEditorStore.getState().setFile(new File([], "a.pdf"), new ArrayBuffer(1), false);
  const download = () => {
    const { fileBuffer, signatures, markDownloaded } = useEditorStore.getState();
    markDownloaded({ fileBuffer: fileBuffer!, signatures });
  };

  it("só existe depois de posicionar algo, e acaba ao baixar", () => {
    open();
    expect(unsaved()).toBe(false);
    useEditorStore.getState().addSignature(signature);
    expect(unsaved()).toBe(true);
    download();
    expect(unsaved()).toBe(false);
    useEditorStore.getState().updateSignature("a", { x: 0.5 });
    expect(unsaved()).toBe(true);
  });

  it("não volta quando um toque ou um desfazer deixa tudo como foi baixado", () => {
    open();
    useEditorStore.getState().addSignature(signature);
    download();
    const { x, y, width, height, rotation } = signature;
    useEditorStore.getState().updateSignature("a", { x, y, width, height, rotation });
    expect(unsaved()).toBe(false);
    useEditorStore.getState().updateSignature("a", { rotation: 90 });
    useEditorStore.getState().updateSignature("a", { rotation });
    expect(unsaved()).toBe(false);
  });

  it("vale para páginas reorganizadas e some ao fechar o documento", () => {
    open();
    useEditorStore.getState().replaceDocument(new ArrayBuffer(2), [], false);
    expect(unsaved()).toBe(true);
    useEditorStore.getState().reset();
    expect(unsaved()).toBe(false);
  });
});
