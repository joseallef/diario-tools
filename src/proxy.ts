import createMiddleware from "next-intl/middleware";
import { NextRequest } from "next/server";
import { routing } from "./i18n/routing";
import { buildPageCsp, NONCE_HEADER } from "./lib/csp";

const handleI18n = createMiddleware(routing);

export default function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const csp = buildPageCsp({
    nonce,
    analytics: Boolean(process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID),
    dev: process.env.NODE_ENV === "development",
  });

  // No pedido, para o Next e o layout porem o nonce nos scripts; na resposta, para o navegador.
  const headers = new Headers(request.headers);
  headers.set(NONCE_HEADER, nonce);
  headers.set("Content-Security-Policy", csp);
  const response = handleI18n(new NextRequest(request, { headers }));
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  // All pathnames except API, Next internals, files with extensions (sitemap.xml, robots.txt, etc.)
  // and the generated images, whose URLs have no extension.
  matcher: ["/((?!api|_next|_vercel|(?:icon1?|apple-icon|opengraph-image)$|.*\\..*).*)"],
};
