# AGENTS.md — AssinarPDF (repo `diario-tools`)

Regras deste projeto, para pessoas e agentes. O que não está aqui segue as boas práticas normais de TypeScript e React.

## O que não pode quebrar

- **O PDF não sai do aparelho.** Abrir, editar, assinar e baixar acontece no navegador. Não crie endpoint que receba o documento, a assinatura ou o nome do arquivo, e não os coloque em log ou analytics. O lint bloqueia acesso à rede em `src/features`.
- **Nada de código de CDN.** Script externo roda na mesma página do documento e quebra o uso offline.
- **Analytics só depois do consentimento** (`src/components/consent`). Novo cookie, storage ou serviço externo entra também em [LGPD.md](./LGPD.md) e na política de privacidade (pt e en).
- **O repositório é público.** Nunca commite segredo nem PDF real, inclusive em teste.

## Estrutura

| Pasta                               | O quê                                                            |
| ----------------------------------- | ---------------------------------------------------------------- |
| `src/app`                           | Rotas finas: metadata, dados e composição                        |
| `src/features/<nome>`               | Domínio: `components/`, `hooks/`, `store/`, `config/` e `utils/` |
| `src/components`                    | Componentes compartilhados; `components/ui` é a base (shadcn)    |
| `src/content`                       | Lista de guias e páginas legais (os textos ficam em `messages`)  |
| `src/lib`, `src/config`, `src/i18n` | Utilitários, configuração do site e rotas por idioma             |
| `src/messages`                      | Todo texto exibido, em `pt.json` e `en.json`                     |

- A dependência só desce: `app` → `features` → `components`/`content` → `lib`/`config`/`i18n`. O lint verifica.
- Cálculo (posição, rotação, tamanho) e manipulação de PDF ficam em `utils/`, sem React, para poderem ser testados.
- Dívida conhecida: `file-upload` e `pdf-editor` importam um ao outro. Não aumente esse ciclo.

## Editor de PDF

- Posição e tamanho são frações (0–1) da página **como ela aparece na tela**, com a rotação do PDF aplicada.
- A rotação na tela é horária; no `pdf-lib`, anti-horária.
- O `react-pdf` toma posse do `ArrayBuffer` que recebe: passe sempre uma cópia (`buffer.slice(0)`).
- O nome do cache offline (`CACHE`) é o mesmo em `public/sw.js` e `OfflineSupport.tsx`.

## Testes

- **Unitário** (`*.test.ts` ao lado do código, Vitest): cálculo, manipulação de PDF, store e consentimento. O piso de cobertura em `vitest.config.mts` só sobe.
- **Navegador** (`e2e/`, Playwright, sobre o build de produção): fluxos inteiros, privacidade e uso offline.
- PDF de teste se cria com `tests/pdf.ts`; não commite arquivo. `readPdf` lê o resultado com o pdf.js, independente do `pdf-lib` que o gerou: confira a posição por ele.
- Corrigiu um bug? Inclua o teste que falhava antes.

## Antes de entregar

- `npm run check`: padrões, formatação, lint sem warnings, tipos e testes unitários. O CI roda também busca de segredos, vulnerabilidades, build e testes no navegador.
- Formatação é do Prettier (`npm run format`), não à mão.
- Mexeu no editor, em consentimento ou no uso offline? Rode `npm run test:e2e`.
- Trabalhe em branch e abra PR; o hook barra push direto na `main`. Não pule os hooks (`--no-verify`).
- **Todo push passa antes pelo revisor**, seja qual for o agente ou a ferramenta. Ver abaixo.
- Commits em português, no padrão `feat:`, `fix:`, `refactor:`, `style:`, `docs:`, `chore:`.

## Revisor obrigatório

1. Faça o commit e rode `npm run revisar`. Outra sessão, que só lê, julga a branch pelas regras de [docs/REVISOR.md](./docs/REVISOR.md).
2. **Aprovou:** pode fazer o push. **Reprovou:** volte, corrija tudo o que foi apontado, faça o commit e revise de novo.
3. Discorda de um ponto? Explique o motivo na mensagem de commit e revise de novo. Após três reprovações, pare e leve o caso ao responsável pelo projeto.

O hook de push confere o veredito, que vale só para aquele conteúdo: qualquer mudança pede nova revisão. Nunca crie ou edite o veredito à mão, nem altere o revisor para passar. Aprovação do revisor não dispensa a autorização da pessoa para fazer o push, nem o CI.
