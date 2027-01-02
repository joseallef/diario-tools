import { create } from "zustand";

export type SignatureType = "draw" | "text" | "image" | "field";

export interface PendingSignature {
  content: string;
  type: SignatureType;
  aspectRatio: number;
}

export interface PageSize {
  width: number;
  height: number;
}

/**
 * Signature placement uses normalized page coordinates (0–1).
 * This keeps position/size correct across zoom, resize and multi-page PDFs.
 */
export interface Signature {
  id: string;
  type: SignatureType;
  content: string;
  /** Left edge as fraction of page width */
  x: number;
  /** Top edge as fraction of page height */
  y: number;
  /** Width as fraction of page width */
  width: number;
  /** Height as fraction of page height */
  height: number;
  page: number;
  /** Intrinsic image width / height */
  aspectRatio: number;
  /** Rotation in degrees (CSS clockwise positive) */
  rotation: number;
}

export interface DownloadedWork {
  fileBuffer: ArrayBuffer;
  signatures: Signature[];
}

interface EditorState {
  file: File | null;
  fileBuffer: ArrayBuffer | null;
  numPages: number;
  /** The uploaded PDF already has a digital signature, which saving would invalidate */
  isDigitallySigned: boolean;
  /** Pages were reordered, turned, removed or merged: worth downloading even with no signature */
  isReorganized: boolean;
  currentPage: number;
  scale: number;
  signatures: Signature[];
  selectedSignatureId: string | null;
  /** Data URL waiting for click-to-place on the PDF */
  pendingSignature: PendingSignature | null;
  /** What the last download contained; null before the first one */
  downloaded: DownloadedWork | null;

  markDownloaded: (work: DownloadedWork) => void;
  setFile: (file: File, buffer: ArrayBuffer, isDigitallySigned: boolean) => void;
  setNumPages: (num: number) => void;
  setCurrentPage: (page: number) => void;
  setScale: (scale: number) => void;
  addSignature: (signature: Signature) => void;
  updateSignature: (id: string, updates: Partial<Signature>) => void;
  removeSignature: (id: string) => void;
  setSelectedSignatureId: (id: string | null) => void;
  /**
   * Copies an item, in the same spot, to every page that doesn't have it yet.
   * `pageSizes` holds each page's displayed size, in page order.
   */
  applyToAllPages: (id: string, pageSizes: PageSize[]) => void;
  /** Swaps in the reorganized document; `signatures` already point to the new page numbers */
  replaceDocument: (
    buffer: ArrayBuffer,
    signatures: Signature[],
    isDigitallySigned: boolean
  ) => void;
  setPendingSignature: (pending: PendingSignature | null) => void;
  reset: () => void;
}

export const useEditorStore = create<EditorState>((set) => ({
  file: null,
  fileBuffer: null,
  numPages: 0,
  isDigitallySigned: false,
  isReorganized: false,
  currentPage: 1,
  scale: 1,
  signatures: [],
  selectedSignatureId: null,
  pendingSignature: null,
  downloaded: null,

  markDownloaded: (downloaded) => set({ downloaded }),
  setFile: (file, buffer, isDigitallySigned) => {
    set({
      file,
      fileBuffer: buffer,
      isDigitallySigned,
      isReorganized: false,
      signatures: [],
      selectedSignatureId: null,
      pendingSignature: null,
      currentPage: 1,
      downloaded: null,
    });
  },
  setNumPages: (num) => set({ numPages: num }),
  setCurrentPage: (page) => set({ currentPage: page }),
  setScale: (scale) => set({ scale }),

  addSignature: (signature) =>
    set((state) => ({
      signatures: [...state.signatures, signature],
      selectedSignatureId: signature.id,
      pendingSignature: null,
    })),

  updateSignature: (id, updates) =>
    set((state) => ({
      signatures: state.signatures.map((sig) => (sig.id === id ? { ...sig, ...updates } : sig)),
    })),

  removeSignature: (id) =>
    set((state) => ({
      signatures: state.signatures.filter((sig) => sig.id !== id),
      selectedSignatureId: state.selectedSignatureId === id ? null : state.selectedSignatureId,
    })),

  applyToAllPages: (id, pageSizes) =>
    set((state) => {
      const source = state.signatures.find((sig) => sig.id === id);
      const from = source && pageSizes[source.page - 1];
      if (!source || !from) return state;
      const copies = pageSizes.flatMap((to, index) => {
        const page = index + 1;
        const copy = { ...source, ...fitToPage(source, from, to), page };
        const exists = state.signatures.some(
          (sig) =>
            sig.page === page &&
            sig.content === copy.content &&
            Math.abs(sig.x - copy.x) < 0.001 &&
            Math.abs(sig.y - copy.y) < 0.001
        );
        return page === source.page || exists ? [] : [{ ...copy, id: crypto.randomUUID() }];
      });
      return { signatures: [...state.signatures, ...copies] };
    }),
  replaceDocument: (buffer, signatures, isDigitallySigned) =>
    set({
      fileBuffer: buffer,
      signatures,
      isDigitallySigned,
      isReorganized: true,
      currentPage: 1,
      selectedSignatureId: null,
      pendingSignature: null,
    }),
  setSelectedSignatureId: (id) => set({ selectedSignatureId: id }),
  setPendingSignature: (pending) => set({ pendingSignature: pending, selectedSignatureId: null }),

  reset: () =>
    set({
      file: null,
      fileBuffer: null,
      numPages: 0,
      isDigitallySigned: false,
      isReorganized: false,
      currentPage: 1,
      scale: 1,
      signatures: [],
      selectedSignatureId: null,
      pendingSignature: null,
      downloaded: null,
    }),
}));

/** By value: a tap rewrites an item without changing it. */
function sameItems(a: Signature[], b: Signature[]): boolean {
  return (
    a.length === b.length &&
    a.every((item, i) =>
      (Object.keys(item) as (keyof Signature)[]).every((key) => item[key] === b[i][key])
    )
  );
}

/** Something was placed or reorganized since the last download. */
export function hasUnsavedWork(
  state: Pick<EditorState, "fileBuffer" | "signatures" | "isReorganized" | "downloaded">
): boolean {
  const { fileBuffer, signatures, isReorganized, downloaded } = state;
  if (!fileBuffer || !(signatures.length > 0 || isReorganized)) return false;
  return downloaded?.fileBuffer !== fileBuffer || !sameItems(downloaded.signatures, signatures);
}

// Registered with the store, not a component: the work outlives navigation between pages.
if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", (event) => {
    if (!hasUnsavedWork(useEditorStore.getState())) return;
    event.preventDefault();
    // Older browsers only ask when this is set.
    event.returnValue = true;
  });
}

/** Default signature width ≈ 28% of page width; height follows aspect ratio. */
export function computeDefaultNormSize(
  aspectRatio: number,
  pageWidthPx: number,
  pageHeightPx: number,
  type: SignatureType = "draw"
): { width: number; height: number } {
  if (type === "field") {
    // Typed fields should look like document text: about 2.5% of the page height.
    const height = 0.025;
    const width = Math.min((height * aspectRatio * pageHeightPx) / pageWidthPx, 0.9);
    return { width, height: (width * pageWidthPx) / (aspectRatio * pageHeightPx) };
  }
  const width = 0.28;
  const height = (width * pageWidthPx) / (aspectRatio * pageHeightPx);
  const maxHeight = 0.18;
  if (height > maxHeight) {
    return {
      width: (maxHeight * aspectRatio * pageHeightPx) / pageWidthPx,
      height: maxHeight,
    };
  }
  return { width, height };
}

/**
 * Placement of an item copied to a page of another size: same printed size (shrunk only if it
 * doesn't fit) and the same relative spot between the margins, so a corner stays a corner.
 */
export function fitToPage(
  item: Pick<Signature, "x" | "y" | "width" | "height">,
  from: PageSize,
  to: PageSize
): Pick<Signature, "x" | "y" | "width" | "height"> {
  if (from.width === to.width && from.height === to.height) {
    return { x: item.x, y: item.y, width: item.width, height: item.height };
  }
  const printedWidth = (item.width * from.width) / to.width;
  const printedHeight = (item.height * from.height) / to.height;
  const shrink = Math.min(1, 0.95 / printedWidth, 0.5 / printedHeight);
  const width = printedWidth * shrink;
  const height = printedHeight * shrink;
  const relocate = (start: number, size: number, newSize: number) =>
    size < 1 ? Math.min(Math.max(start / (1 - size), 0), 1) * (1 - newSize) : 0;
  return {
    x: relocate(item.x, item.width, width),
    y: relocate(item.y, item.height, height),
    width,
    height,
  };
}
