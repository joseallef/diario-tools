/**
 * Pre-commit: Prettier e ESLint nos arquivos em stage.
 *
 * Lê o conteúdo do índice do git, não o da pasta: com `git add -p`, o que vai para o commit pode
 * ser diferente do que está no disco.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { ESLint } from "eslint";
import * as prettier from "prettier";

const LINTED = /\.(ts|tsx|js|jsx|mjs|cjs)$/;

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

const staged = git("diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z")
  .split("\0")
  .filter(Boolean);

const eslint = new ESLint({ cache: false });
const unformatted = [];
const results = [];

for (const file of staged) {
  const info = await prettier.getFileInfo(file, { ignorePath: ".prettierignore" });
  const isLinted = LINTED.test(file) && !(await eslint.isPathIgnored(file));
  const isFormatted = !info.ignored && info.inferredParser;
  if (!isLinted && !isFormatted) continue;

  const content = git("show", `:${file}`);
  if (isFormatted) {
    const options = await prettier.resolveConfig(file);
    const ok = await prettier.check(content, { ...options, filepath: file }).catch(() => false);
    if (!ok) unformatted.push(file);
  }
  if (isLinted) {
    results.push(...(await eslint.lintText(content, { filePath: path.resolve(file) })));
  }
}

const problems = results.reduce((sum, r) => sum + r.errorCount + r.warningCount, 0);
if (problems > 0) console.error((await eslint.loadFormatter("stylish")).format(results));
if (unformatted.length > 0) {
  console.error(
    `[hooks] Fora do padrão do Prettier (rode "npm run format" e dê git add de novo):\n- ${unformatted.join("\n- ")}`
  );
}
if (problems > 0 || unformatted.length > 0) process.exit(1);
