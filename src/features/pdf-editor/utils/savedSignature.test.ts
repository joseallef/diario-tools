import { beforeEach, describe, expect, it, vi } from "vitest";
import { createStorage } from "../../../../tests/storage";
import { deleteSavedSignature, loadSavedSignature, saveSignature } from "./savedSignature";

const PNG = "data:image/png;base64,AAAA";

describe("assinatura salva", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { localStorage: createStorage() });
  });

  it("salva, lê e apaga", () => {
    expect(loadSavedSignature()).toBeNull();
    expect(saveSignature(PNG)).toBe(true);
    expect(loadSavedSignature()).toBe(PNG);
    deleteSavedSignature();
    expect(loadSavedSignature()).toBeNull();
  });

  it("ignora conteúdo que não é uma imagem PNG", () => {
    saveSignature("javascript:alert(1)");
    expect(loadSavedSignature()).toBeNull();
  });

  it("avisa quando o navegador bloqueia o armazenamento", () => {
    vi.stubGlobal("window", {
      get localStorage(): Storage {
        throw new Error("bloqueado");
      },
    });
    expect(saveSignature(PNG)).toBe(false);
    expect(loadSavedSignature()).toBeNull();
    expect(() => deleteSavedSignature()).not.toThrow();
  });
});
