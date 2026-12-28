import type { Metadata } from "next"
import { Geist_Mono, Ubuntu } from "next/font/google"
import { GoogleTagManager } from "@next/third-parties/google"
import { I18nProvider } from "@/lib/i18n-provider"
import etMessages from "@/messages/et.json"
import enMessages from "@/messages/en.json"
import ruMessages from "@/messages/ru.json"
import { renderLdJson } from "@/lib/json-ld-generator"
import { absoluteUrl, BASE_URL, canonicalUrl } from "@/lib/url-utils"
import CookieConsentBanner from "@/app/components/analytics/CookieConsentBanner"
import AttributionCapture from "@/app/components/analytics/AttributionCapture"
import PageViewTracker from "@/app/components/analytics/PageViewTracker"
import { CONSENT_DEFAULT_SNIPPET } from "@/app/components/analytics/consent"

// GTM must not load on Vercel preview deployments (analytics audit 27.10.2026:
// preview traffic was polluting production GA4). VERCEL_ENV is a Vercel system
// env ("production" | "preview") available at build and runtime; it is unset
// locally, where GTM stays available for testing (localhost is filtered
// GTM-side instead — see scripts/gtm-audit.ts hostname exception).
const gtmId =
  process.env.NEXT_PUBLIC_GTM_ID && process.env.VERCEL_ENV !== "preview"
    ? process.env.NEXT_PUBLIC_GTM_ID
    : undefined

const ubuntu = Ubuntu({
  variable: "--font-ubuntu",
  subsets: ["latin", "latin-ext"],
  weight: ["300", "400", "500", "700"],
})

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  // Used only for below-the-fold price numbers - skip the head preload.
  preload: false,
})

// LocalBusiness (Organization + Place) is required so that the `geo` and
// `openingHoursSpecification` properties below are valid per schema.org —
// they do not exist on the plain `Organization` type and caused a
// sitewide "Schema.org validation error" in SEO audits.
const ORGANIZATION_SCHEMA = {
  "@context": "https://schema.org",
  "@id": `${canonicalUrl("/")}#organization`,
  "@type": "LocalBusiness",
  name: "SPS Grupp OÜ",
  description:
    "SPS Grupp OÜ (asutatud 2006) on professionaalne koristus- ja remonditeenuste ettevõte: 300+ töötajat, 200+ klienti, üle 1 000 000 m² hoolduses. Teenindame ärikliente Tallinnas ja Harjumaal. ISO 9001 ja ISO 14001 sertifitseeritud.",
  url: canonicalUrl("/"),
  logo: absoluteUrl("/SPS_LOGO.svg"),
  priceRange: "€€",
  numberOfEmployees: {
    "@type": "QuantitativeValue",
    minValue: 300,
  },
  award: ["ISO 9001", "ISO 14001"],
  knowsAbout: [
    "Hoolduskoristus",
    "Kontori koristus",
    "Kaubanduspindade koristus",
    "Tootmishoonete koristus",
    "Suurpuhastus",
    "Akende pesu",
    "Ehitusjärgne koristus",
    "Puhastusteenused",
    "Välikoristus",
    "Remonditeenused",
  ],
  /* Masinloetav teenusekataloog (28.12.2026): GSC-s ja AI-vastustes esinevad
   * täpsed teenusenimetused koos kanooniliste URL-idega, et Google ja AI
   * mudelid seostaksid SPS Gruppi konkreetsete teenustega (mitte ainult
   * üldise „koristusfirma" terminiga). */
  hasOfferCatalog: {
    "@type": "OfferCatalog",
    name: "Koristus- ja puhastusteenused Tallinnas ja Harjumaal",
    itemListElement: [
      { name: "Hoolduskoristus", path: "/koristusteenus/hoolduskoristus" },
      { name: "Kontori koristus", path: "/koristusteenus/kontori-koristus" },
      { name: "Kaubanduspindade koristus", path: "/koristusteenus/kaubanduspindade-koristus" },
      { name: "Tootmishoonete koristus", path: "/koristusteenus/tootmishoonete-koristus" },
      { name: "Suurpuhastus", path: "/puhastusteenused/suurpuhastus" },
      { name: "Akende pesu", path: "/koristusteenus/valikoristus/akende-pesu" },
      { name: "Ehitusjärgne koristus", path: "/puhastusteenused/ehitusjargne-koristus" },
      { name: "Suitsu- ja tulekahjustuste puhastamine", path: "/puhastusteenused/suitsu-ja-tulekahjustuste-puhastamine" },
      { name: "Ehitusprahi äravedu", path: "/ehitusprahi-aravedu" },
    ].map((s) => ({
      "@type": "Offer",
      itemOffered: {
        "@type": "Service",
        name: s.name,
        url: canonicalUrl(s.path),
        provider: { "@id": `${canonicalUrl("/")}#organization` },
      },
    })),
  },
  address: {
    "@type": "PostalAddress",
    streetAddress: "Mustamäe tee 46",
    addressLocality: "Tallinn",
    postalCode: "10621",
    addressCountry: "EE",
  },
  contactPoint: {
    "@type": "ContactPoint",
    telephone: "+372-662-3328",
    contactType: "customer service",
    email: "info@spsgrupp.ee",
    availableLanguage: ["Estonian", "Russian", "English"],
  },
  areaServed: ["Tallinn", "Harjumaa"],
  identifier: {
    "@type": "PropertyValue",
    propertyID: "registryCode",
    value: "11394806",
  },
  taxID: "EE101460268",
  foundingDate: "2006",
  sameAs: [
    "https://www.facebook.com/Puhastusteenused",
    "https://www.instagram.com/spsgrupp.ee/",
    "https://www.linkedin.com/company/sps-grupp-o%C3%BC",
    "https://www.wikidata.org/wiki/Q142123264",
  ],
  geo: {
    "@type": "GeoCoordinates",
    latitude: 59.4161835,
    longitude: 24.6919117,
  },
  openingHoursSpecification: {
    "@type": "OpeningHoursSpecification",
    dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
    opens: "09:00",
    closes: "18:00",
  },
}

const messagesByLocale = {
  et: etMessages,
  en: enMessages,
  ru: ruMessages,
}

export type SiteLocale = keyof typeof messagesByLocale

export const rootMetadata: Metadata = {
  metadataBase: new URL(BASE_URL),
  title: "SPS Grupp",
  description: "SPS Grupp - Hästi juhitud ettevõte",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
      { url: "/favicon-16x16.png", type: "image/png", sizes: "16x16" },
      { url: "/favicon-32x32.png", type: "image/png", sizes: "32x32" },
      { url: "/favicon-96x96.png", type: "image/png", sizes: "96x96" },
      { url: "/android-chrome-192x192.png", type: "image/png", sizes: "192x192" },
      { url: "/android-chrome-512x512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: [
      { url: "/apple-touch-icon-57x57.png", sizes: "57x57" },
      { url: "/apple-touch-icon-60x60.png", sizes: "60x60" },
      { url: "/apple-touch-icon-72x72.png", sizes: "72x72" },
      { url: "/apple-touch-icon-76x76.png", sizes: "76x76" },
      { url: "/apple-touch-icon-114x114.png", sizes: "114x114" },
      { url: "/apple-touch-icon-120x120.png", sizes: "120x120" },
      { url: "/apple-touch-icon-144x144.png", sizes: "144x144" },
      { url: "/apple-touch-icon-152x152.png", sizes: "152x152" },
      { url: "/apple-touch-icon-167x167.png", sizes: "167x167" },
      { url: "/apple-touch-icon-180x180.png", sizes: "180x180" },
      { url: "/apple-touch-icon.png", sizes: "180x180" },
    ],
    other: [
      { rel: "mask-icon", url: "/safari-pinned-tab.svg", color: "#1a3358" },
      {
        rel: "manifest",
        url: "/site.webmanifest",
      },
    ],
  },
  other: {
    "msapplication-TileColor": "#1a3358",
    "msapplication-config": "/browserconfig.xml",
    "theme-color": "#1a3358",
  },
}

export function RootShell({
  locale,
  children,
}: Readonly<{
  locale: SiteLocale
  children: React.ReactNode
}>) {
  const messages = messagesByLocale[locale]
  const skipLinkText = messages.skipLink.text

  return (
    <html
      lang={locale}
      className={`${ubuntu.variable} ${geistMono.variable} h-full antialiased no-js`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        {gtmId ? (
          // Consent Mode v2 defaults must run before GTM loads (GTM loads
          // after hydration, so this parse-time inline script always wins).
          <script
            dangerouslySetInnerHTML={{ __html: CONSENT_DEFAULT_SNIPPET }}
          />
        ) : null}
        <I18nProvider locale={locale} messages={messages}>
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-[10000] focus:bg-[#17345a] focus:text-white focus:px-5 focus:py-3 focus:rounded-lg focus:text-[15px] focus:font-medium focus:outline-none focus:ring-2 focus:ring-[#3abeff] focus:ring-offset-2"
          >
            {skipLinkText}
          </a>
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: renderLdJson(ORGANIZATION_SCHEMA),
            }}
          />
          {children}
          <AttributionCapture />
          <PageViewTracker />
          {gtmId ? <CookieConsentBanner /> : null}
        </I18nProvider>
        {gtmId ? <GoogleTagManager gtmId={gtmId} /> : null}
      </body>
    </html>
  )
}
