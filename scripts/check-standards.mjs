/**
 * Regras do projeto que o ESLint e o TypeScript não enxergam (ver AGENTS.md).
 * Usa só módulos do Node: roda antes de instalar as dependências.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const problems = [];

/** Textos por caminho: { "Dropzone.maxSize": "Arquivos de até 50 MB" } */
function flatten(value, prefix = "") {
  if (typeof value === "string") return { [prefix]: value };
  return Object.assign(
    {},
    ...Object.entries(value).map(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key)
    )
  );
}

/** Variáveis de um texto ICU, sem confundir com elas os textos do plural: `other {Nada}`. */
const variables = (text) =>
  [
    ...new Set(
      [...text.matchAll(/(?<!\b(?:zero|one|two|few|many|other)\s*|=\d+\s*)\{\s*(\w+)\s*[,}]/g)].map(
        (match) => match[1]
      )
    ),
  ]
    .sort()
    .join(", ");

function checkTranslations() {
  const pt = flatten(JSON.parse(read("src/messages/pt.json")));
  const en = flatten(JSON.parse(read("src/messages/en.json")));
  for (const key of new Set([...Object.keys(pt), ...Object.keys(en)])) {
    if (!(key in en)) problems.push(`Tradução: "${key}" falta em en.json.`);
    else if (!(key in pt)) problems.push(`Tradução: "${key}" falta em pt.json.`);
    else if (variables(pt[key]) !== variables(en[key])) {
      problems.push(
        `Tradução: "${key}" usa variáveis diferentes (pt: ${variables(pt[key]) || "nenhuma"}; en: ${variables(en[key]) || "nenhuma"}).`
      );
    }
  }
}

/** Script de CDN roda na mesma página do documento, vê o IP do usuário e quebra o uso offline. */
function checkThirdPartyCode() {
  const cdn =
    /\b(?:unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|esm\.sh|cdn\.skypack\.dev)\b/;
  const files = ["src", "public"].flatMap((dir) =>
    fs
      .readdirSync(path.join(root, dir), { recursive: true })
      .map((file) => path.join(dir, file))
      .filter((file) => /\.(ts|tsx|js|mjs|css|html)$/.test(file))
  );
  for (const file of files) {
    if (cdn.test(read(file))) {
      problems.push(`${file}: carrega código de uma CDN. Sirva o arquivo pelo próprio app.`);
    }
  }
}

/** A página prepara o cache que o service worker lê: nomes diferentes quebram o uso offline. */
function checkOfflineCacheName() {
  const name = (file) => /\bconst CACHE = "([^"]+)"/.exec(read(file))?.[1];
  const worker = name("public/sw.js");
  const page = name("src/components/OfflineSupport.tsx");
  if (!worker || worker !== page) {
    problems.push(
      `Offline: CACHE é "${worker}" em public/sw.js e "${page}" em OfflineSupport.tsx; precisam ser iguais.`
    );
  }
}

checkTranslations();
checkThirdPartyCode();
checkOfflineCacheName();

if (problems.length > 0) {
  console.error(`[padrões] ${problems.length} problema(s):\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log("[padrões] Traduções, código de terceiros e cache offline OK.");
