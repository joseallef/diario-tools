import { siteConfig } from "@/config/site";
import { NONCE_HEADER } from "@/lib/csp";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Script from "next/script";

export const metadata: Metadata = {
  metadataBase: new URL(siteConfig.url),
  title: {
    default: "Assinar PDF Online Grátis | AssinarPDF",
    template: `%s | ${siteConfig.name}`,
  },
  description:
    "Assine PDF online grátis no navegador. Sem cadastro, sem upload para servidores. Privacidade total.",
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icon", sizes: "48x48", type: "image/png" },
      { url: "/icon1", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-icon", sizes: "180x180", type: "image/png" }],
  },
};

/** Google Consent Mode v2 — default denied before any analytics tag. */
const CONSENT_DEFAULT_SCRIPT = `
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('consent', 'default', {
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
  analytics_storage: 'denied',
  wait_for_update: 500
});
`;

/** Root shell — html/body live in `[locale]/layout` for i18n. */
export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;

  return (
    <>
      <Script id="ga-consent-default" strategy="beforeInteractive" nonce={nonce}>
        {CONSENT_DEFAULT_SCRIPT}
      </Script>
      {children}
    </>
  );
}
