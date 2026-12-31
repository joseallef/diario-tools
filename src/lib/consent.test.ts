import { beforeEach, describe, expect, it, vi } from "vitest";
import { createStorage } from "../../tests/storage";
import {
  applyGtagConsent,
  CONSENT_STORAGE_KEY,
  createConsent,
  readConsent,
  writeConsent,
} from "./consent";

describe("consentimento", () => {
  const gtag = vi.fn();

  beforeEach(() => {
    gtag.mockClear();
    vi.stubGlobal("window", { localStorage: createStorage(), gtag });
  });

  it("sem escolha guardada, não há consentimento", () => {
    expect(readConsent()).toBeNull();
  });

  it.each([true, false])("guarda e lê a escolha (analytics: %s)", (analytics) => {
    const consent = createConsent(analytics);
    writeConsent(consent);
    expect(readConsent()).toEqual(consent);
  });

  it.each([
    ["JSON inválido", "{"],
    ["versão antiga", JSON.stringify({ version: 0, analytics: true })],
    ["analytics que não é booleano", JSON.stringify({ version: 1, analytics: "sim" })],
  ])("pergunta de novo diante de %s", (_, stored) => {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, stored);
    expect(readConsent()).toBeNull();
  });

  it("aceitar libera só a medição, nunca anúncios", () => {
    applyGtagConsent(true);
    expect(gtag).toHaveBeenCalledWith("consent", "update", {
      analytics_storage: "granted",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
    });
  });

  it("recusar bloqueia a medição", () => {
    applyGtagConsent(false);
    expect(gtag.mock.calls[0][2]).toMatchObject({ analytics_storage: "denied" });
  });
});
