import { defineConfig, devices } from "@playwright/test";

const isCI = Boolean(process.env.CI);
/** Porta própria, para não disputar com o `npm run dev`. */
const baseURL = "http://localhost:3100";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  workers: 2,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: isCI ? [["github"], ["list"], ["html", { open: "never" }]] : "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    locale: "pt-BR",
    viewport: { width: 1280, height: 1000 },
    trace: "retain-on-failure",
  },
  // Build de produção: o uso offline e o carregamento do leitor de PDF só existem nele.
  webServer: {
    command: `${isCI ? "" : "npm run build && "}npm run start -- -p 3100`,
    url: baseURL,
    timeout: 180_000,
    // ID falso de propósito: liga o código do Analytics para testar o consentimento.
    env: { NEXT_PUBLIC_GA_MEASUREMENT_ID: "G-E2ETESTE00" },
  },
});
