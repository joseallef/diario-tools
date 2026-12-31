import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

export default createMiddleware(routing);

export const config = {
  // All pathnames except API, Next internals, files with extensions (sitemap.xml, robots.txt, etc.)
  // and the generated images, whose URLs have no extension.
  matcher: ["/((?!api|_next|_vercel|(?:icon1?|apple-icon|opengraph-image)$|.*\\..*).*)"],
};
