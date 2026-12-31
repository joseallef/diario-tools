import createNextIntlPlugin from "next-intl/plugin";
import type { NextConfig } from "next";
import { WORKER_CSP } from "./src/lib/csp";

const withNextIntl = createNextIntlPlugin();

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // O `next dev` escreveria instruções no AGENTS.md. As regras do projeto quem escreve somos nós.
  agentRules: false,
  experimental: { agentUpgrade: false },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
      ...["/_next/static/:path*", "/sw.js"].map((source) => ({
        source,
        headers: [{ key: "Content-Security-Policy", value: WORKER_CSP }],
      })),
      {
        source: "/sitemap.xml",
        headers: [
          { key: "Content-Type", value: "application/xml; charset=utf-8" },
          { key: "Cache-Control", value: "public, max-age=3600, s-maxage=3600" },
          { key: "X-Robots-Tag", value: "noindex" },
        ],
      },
      {
        source: "/robots.txt",
        headers: [
          { key: "Content-Type", value: "text/plain; charset=utf-8" },
          { key: "Cache-Control", value: "public, max-age=3600, s-maxage=3600" },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
