import { describe, expect, it } from "vitest";
import { buildPageCsp, WORKER_CSP } from "./csp";

const parse = (csp: string) =>
  Object.fromEntries(csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1)]));
const page = (options = {}) =>
  parse(buildPageCsp({ nonce: "abc", analytics: true, dev: false, ...options }));

describe("CSP das páginas", () => {
  it("em produção, script só do site, com nonce ou do Google, sem eval nem inline", () => {
    expect(page()["script-src"]).toEqual([
      "'self'",
      "'nonce-abc'",
      "https://*.googletagmanager.com",
    ]);
  });

  it("sem Analytics configurado, nenhum endereço externo é liberado", () => {
    const csp = buildPageCsp({ nonce: "abc", analytics: false, dev: false });
    expect(csp).not.toMatch(/https?:|wss?:/);
    expect(parse(csp)["connect-src"]).toEqual(["'self'"]);
  });

  it("com Analytics, o único destino externo é o Google", () => {
    const hosts = Object.values(page())
      .flat()
      .filter((source) => source.startsWith("http"));
    expect(new Set(hosts)).toEqual(
      new Set([
        "https://*.googletagmanager.com",
        "https://*.google-analytics.com",
        "https://*.analytics.google.com",
      ])
    );
  });

  it("eval e WebSocket só existem no desenvolvimento", () => {
    expect(page({ dev: true })["script-src"]).toContain("'unsafe-eval'");
    expect(page({ dev: true })["connect-src"]).toContain("ws:");
    expect(buildPageCsp({ nonce: "abc", analytics: true, dev: false })).not.toMatch(/eval|ws:/);
  });
});

it("o worker do PDF não fala com nenhum outro site", () => {
  expect(parse(WORKER_CSP)["default-src"]).toEqual(["'self'"]);
  expect(WORKER_CSP).not.toMatch(/https?:|\*/);
});
