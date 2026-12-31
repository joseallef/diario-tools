/**
 * Revisor obrigatório antes do push (regras em docs/REVISOR.md).
 *
 *   npm run revisar                    revisa o que está commitado na branch e guarda o veredito
 *   node scripts/review.mjs --check    usado pelo pre-push: só passa se o veredito for aprovado
 *
 * O veredito vale para o conteúdo exato (diff + mensagens de commit). Mudou algo, revisa de novo;
 * não mudou nada, a reprovação continua valendo e não adianta repetir até passar.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = "origin/main";
const RULES = "docs/REVISOR.md";
const MAX_DIFF = 600_000;
const TIMEOUT = 15 * 60_000;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["approved", "problems", "suggestions"],
  properties: {
    approved: { type: "boolean" },
    problems: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["file", "line", "problem", "fix"],
        properties: {
          file: { type: "string" },
          line: { type: "integer" },
          problem: { type: "string" },
          fix: { type: "string" },
        },
      },
    },
    suggestions: { type: "array", items: { type: "string" } },
  },
};

const git = (...args) =>
  execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });

function fail(message) {
  console.error(`[revisor] ${message}`);
  process.exit(1);
}

function show({ approved, problems, suggestions }) {
  const lines = [
    approved ? "APROVADO: pode fazer o push." : "REPROVADO: corrija e revise de novo.",
  ];
  for (const { file, line, problem, fix } of problems) {
    lines.push(`\n- ${file}:${line}\n  Problema: ${problem}\n  Correção: ${fix}`);
  }
  if (suggestions.length > 0) lines.push("\nSugestões (não bloqueiam):");
  for (const suggestion of suggestions) lines.push(`- ${suggestion}`);
  console.log(`[revisor] ${lines.join("\n")}`);
}

let base;
try {
  base = git("merge-base", BASE, "HEAD").trim();
} catch {
  fail(`Não achei ${BASE} para comparar. Rode: git fetch origin`);
}
const diffArgs = ["diff", "--no-ext-diff", "--no-color", base, "HEAD"];
const messages = git("log", "--reverse", "--format=%B%n---", `${base}..HEAD`);
const fingerprint = createHash("sha256")
  .update(messages)
  .update(git(...diffArgs, "--full-index", "--binary"))
  .digest("hex");

// Dentro do .git: não vai para o repositório e vale para todas as worktrees.
const verdictDir = path.resolve(git("rev-parse", "--git-common-dir").trim(), "revisor");
const verdictFile = path.join(verdictDir, `${fingerprint}.json`);
const saved = fs.existsSync(verdictFile) && JSON.parse(fs.readFileSync(verdictFile, "utf8"));

if (process.argv.includes("--check")) {
  if (!saved) fail("Push bloqueado: esta versão não passou pelo revisor. Rode: npm run revisar");
  if (!saved.approved) {
    show(saved);
    fail("Push bloqueado: o revisor reprovou esta versão.");
  }
  console.log("[revisor] Aprovado.");
  process.exit(0);
}

if (saved) {
  show(saved);
  process.exit(saved.approved ? 0 : 1);
}
if (git("status", "--porcelain", "--untracked-files=no").trim()) {
  fail("Há mudanças sem commit. O revisor olha o que será enviado: faça o commit antes.");
}
const diff = git(...diffArgs, "--", ".", ":(exclude)package-lock.json");
if (diff.length > MAX_DIFF)
  fail("Mudança grande demais para uma revisão só. Divida em PRs menores.");

// A versão da main tem prioridade: uma branch não afrouxa as regras que vão julgá-la.
let rules;
try {
  rules = git("show", `${base}:${RULES}`);
} catch {
  rules = git("show", `HEAD:${RULES}`);
}

/** O package-lock não vai inteiro para o revisor; pacote que não vem do npm, sim. */
const foreignPackages = git(...diffArgs, "--unified=0", "--", "package-lock.json")
  .split("\n")
  .filter((line) => /^\+\s*"resolved":(?!\s*"https:\/\/registry\.npmjs\.org\/)/.test(line))
  .join("\n");

/** O revisor é outra sessão: sai o que liga à que escreveu o código e fica o login. */
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) => !key.startsWith("CLAUDE") || /^CLAUDE_(CONFIG_DIR|CODE_OAUTH_TOKEN)$/.test(key)
  )
);

function review(cwd) {
  const result = spawnSync(
    "claude",
    [
      "--print",
      "--restricted", // sem comandos, sem configuração do projeto e preso à pasta da revisão
      "--strict-mcp-config",
      "--no-session-persistence",
      "--tools=Read,Grep,Glob",
      "--output-format=json",
      `--json-schema=${JSON.stringify(SCHEMA)}`,
      `--append-system-prompt=${rules}`,
    ],
    {
      cwd,
      env,
      encoding: "utf8",
      timeout: TIMEOUT,
      maxBuffer: 64 * 1024 * 1024,
      input: [
        "Revise esta mudança conforme as regras do revisor.",
        `<commits>\n${messages}</commits>`,
        `<arquivos>\n${git(...diffArgs, "--stat")}</arquivos>`,
        `<pacotes-fora-do-npm>\n${foreignPackages || "nenhum"}\n</pacotes-fora-do-npm>`,
        `<diff>\n${diff}</diff>`,
      ].join("\n\n"),
    }
  );
  if (result.error?.code === "ENOENT") {
    throw new Error("O revisor usa o Claude Code. Instale o comando `claude` e faça login.");
  }
  let verdict;
  try {
    verdict = JSON.parse(result.stdout).structured_output;
  } catch {
    // tratado abaixo, junto com a resposta sem veredito
  }
  if (result.status !== 0 || !verdict) {
    const detail = result.error?.message || result.stderr || result.stdout;
    throw new Error(`O revisor não respondeu; nada foi aprovado.\n${detail.slice(0, 2000)}`);
  }
  return { ...verdict, approved: verdict.approved && verdict.problems.length === 0 };
}

console.log("[revisor] Revisando a branch. Pode levar alguns minutos.");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "revisor-"));
const checkout = path.join(tmp, "codigo");
let verdict;
try {
  // Cópia limpa do commit: sem .env nem arquivo solto da pasta de trabalho.
  git("worktree", "add", "--detach", checkout, "HEAD");
  verdict = review(checkout);
} catch (error) {
  console.error(`[revisor] ${error.message}`);
} finally {
  try {
    git("worktree", "remove", "--force", checkout);
  } catch {
    // a pasta pode nem ter sido criada
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
if (!verdict) process.exit(1);

fs.mkdirSync(verdictDir, { recursive: true });
fs.writeFileSync(verdictFile, JSON.stringify(verdict, null, 2));
show(verdict);
process.exit(verdict.approved ? 0 : 1);
