import { describe, expect, it } from "vitest";
import { getLanguageAlternates, getLocaleUrl, getOgLocale, siteConfig } from "./site";

describe("URLs por idioma", () => {
  it.each([
    ["pt", "", "/"],
    ["pt", "/privacidade", "/privacidade"],
    ["pt", "termos", "/termos"],
    ["en", "", "/en"],
    ["en", "/privacidade", "/en/privacidade"],
  ])("%s %s → %s", (locale, path, expected) => {
    expect(getLocaleUrl(locale, path)).toBe(siteConfig.url + expected);
  });

  it("hreflang aponta para os dois idiomas, com o português de padrão", () => {
    expect(getLanguageAlternates("/termos")).toEqual({
      "x-default": `${siteConfig.url}/termos`,
      pt: `${siteConfig.url}/termos`,
      en: `${siteConfig.url}/en/termos`,
    });
  });

  it("idioma desconhecido usa o padrão no Open Graph", () => {
    expect(getOgLocale("en")).toBe("en_US");
    expect(getOgLocale("fr")).toBe("pt_BR");
  });
});
