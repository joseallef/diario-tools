/** Header interno: leva o nonce do proxy até o layout. */
export const NONCE_HEADER = "x-nonce";

const GA_IMAGES = "https://*.google-analytics.com https://*.googletagmanager.com";
const GA_CONNECT = `${GA_IMAGES} https://*.analytics.google.com`;

function serialize(directives: Record<string, string>): string {
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.trim().replace(/\s+/g, " ")}`)
    .join("; ");
}

/**
 * Content-Security-Policy das páginas: o navegador só fala com o próprio site e, se o Analytics
 * estiver configurado, com o Google. É a trava que impede o PDF de sair mesmo com um pacote
 * malicioso rodando na página. Serviço externo novo precisa entrar aqui e no LGPD.md.
 */
export function buildPageCsp({
  nonce,
  analytics,
  dev,
}: {
  nonce: string;
  analytics: boolean;
  dev: boolean;
}): string {
  return serialize({
    "default-src": "'self'",
    // O `next dev` usa eval para recarregar o código.
    "script-src": `'self' 'nonce-${nonce}' ${analytics ? "https://*.googletagmanager.com" : ""} ${dev ? "'unsafe-eval'" : ""}`,
    // Posição e tamanho dos itens são estilos inline do React.
    "style-src": "'self' 'unsafe-inline'",
    "img-src": `'self' data: blob: ${analytics ? GA_IMAGES : ""}`,
    "font-src": "'self' data:",
    "connect-src": `'self' ${analytics ? GA_CONNECT : ""} ${dev ? "ws:" : ""}`,
    "worker-src": "'self'",
    "object-src": "'none'",
    "base-uri": "'none'",
    "form-action": "'self'",
    "frame-ancestors": "'self'",
  });
}

/**
 * O worker que lê o PDF e o service worker seguem o header do próprio arquivo, não o da página.
 * Nenhum dos dois precisa falar com outro site.
 */
export const WORKER_CSP = serialize({
  "default-src": "'self'",
  "object-src": "'none'",
  "base-uri": "'none'",
});
