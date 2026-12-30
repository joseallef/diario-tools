import { create } from "zustand";

export type SignatureType = "draw" | "text" | "image" | "field";

export interface PendingSignature {
  content: string;
  type: SignatureType;
  aspectRatio: number;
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

interface EditorState {
  file: File | null;
  fileBuffer: ArrayBuffer | null;
  numPages: number;
  /** The uploaded PDF already has a digital signature, which saving would invalidate */
  isDigitallySigned: boolean;
  currentPage: number;
  scale: number;
  signatures: Signature[];
  selectedSignatureId: string | null;
  /** Data URL waiting for click-to-place on the PDF */
  pendingSignature: PendingSignature | null;

  setFile: (file: File, buffer: ArrayBuffer, isDigitallySigned: boolean) => void;
  setNumPages: (num: number) => void;
  setCurrentPage: (page: number) => void;
  setScale: (scale: number) => void;
  addSignature: (signature: Signature) => void;
  updateSignature: (id: string, updates: Partial<Signature>) => void;
  removeSignature: (id: string) => void;
  setSelectedSignatureId: (id: string | null) => void;
  /** Copies an item, in the same spot, to every page that doesn't have it yet */
  applyToAllPages: (id: string) => void;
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
  currentPage: 1,
  scale: 1,
  signatures: [],
  selectedSignatureId: null,
  pendingSignature: null,

  setFile: (file, buffer, isDigitallySigned) => {
    set({
      file,
      fileBuffer: buffer,
      isDigitallySigned,
      signatures: [],
      selectedSignatureId: null,
      pendingSignature: null,
      currentPage: 1,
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

  applyToAllPages: (id) =>
    set((state) => {
      const source = state.signatures.find((sig) => sig.id === id);
      if (!source) return state;
      const taken = new Set(
        state.signatures
          .filter(
            (sig) => sig.content === source.content && sig.x === source.x && sig.y === source.y
          )
          .map((sig) => sig.page)
      );
      const copies = Array.from({ length: state.numPages }, (_, i) => i + 1)
        .filter((page) => !taken.has(page))
        .map((page) => ({ ...source, id: crypto.randomUUID(), page }));
      return { signatures: [...state.signatures, ...copies] };
    }),
  replaceDocument: (buffer, signatures, isDigitallySigned) =>
    set({
      fileBuffer: buffer,
      signatures,
      isDigitallySigned,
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
      currentPage: 1,
      scale: 1,
      signatures: [],
      selectedSignatureId: null,
      pendingSignature: null,
    }),
}));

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
