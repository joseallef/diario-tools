# Diario Tools - Assinador de PDF

Projeto SaaS de assinatura de arquivos PDF focado em privacidade, performance e simplicidade.

## Stack

- **Framework:** Next.js 16 (App Router)
- **Linguagem:** TypeScript
- **Estilização:** Tailwind CSS v4 + Shadcn/ui
- **PDF Core:** pdf-lib + react-pdf
- **State:** Zustand

## Como Rodar

1. Instalar dependências:

   ```bash
   npm install
   ```

2. Rodar servidor de desenvolvimento:

   ```bash
   npm run dev
   ```

3. Abrir [http://localhost:3000](http://localhost:3000)

## Qualidade

```bash
npm run check      # padrões, formatação, lint, tipos e testes unitários
npm run test:e2e   # testes no navegador, sobre o build de produção
npm run format     # corrige a formatação
```

O `npm install` ativa os hooks do git: o commit verifica os arquivos em stage, e o push exige a aprovação do revisor (`npm run revisar`, que usa o Claude Code), roda o `check` e bloqueia envio direto para a `main`. O CI repete o `check` em cada PR, com busca de segredos, vulnerabilidades, build e testes no navegador.

Na primeira vez, instale o navegador dos testes: `npx playwright install chromium`. Regras do projeto em [AGENTS.md](./AGENTS.md).

## Estrutura

- `src/features`: Lógica de negócio (Editor, Upload).
- `src/components/ui`: Componentes base (Shadcn).
- `src/lib`: Utilitários puros.

## Decisões de Design

- **Client-Side First:** O PDF é processado no navegador para garantir privacidade e custo zero de infra.
- **UI Invisível:** Foco total no documento. Cores neutras (Slate) e feedback constante.
