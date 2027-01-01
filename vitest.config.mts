import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["src/**/*.test.ts"],
    unstubGlobals: true,
    // O next-intl importa "next/navigation" sem extensão, que o Node puro não resolve.
    server: { deps: { inline: ["next-intl"] } },
    coverage: {
      provider: "v8",
      reporter: ["text"],
      // Só regra pura. Telas e o que depende de canvas (compressPdf, signatureImage) são cobertos
      // pelos testes e2e.
      include: [
        "src/config/site.ts",
        "src/lib/{consent,offlineCache}.ts",
        "src/features/pdf-editor/store/**",
        "src/features/pdf-editor/utils/{flattenWidgets,organizePdf,paperInk,pdfProcessing,savedSignature,signatureSpots,xray}.ts",
      ],
      // Piso logo abaixo do que a suíte cobre. Suba quando a cobertura subir; não baixe para passar.
      thresholds: { lines: 93, branches: 87, functions: 87 },
    },
  },
});
