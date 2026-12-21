import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/manrope/index.css";
import "./globals.css";
import { SileoToaster } from "@/components/SileoToaster";
import { CookieBanner } from "@/components/CookieBanner";

const siteUrl = process.env.BETTER_AUTH_URL || "https://kornhwa.didg.cl";

export const viewport: Viewport = {
  themeColor: "#0e0c14",
  colorScheme: "dark",
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  applicationName: "Kornhwa",
  title: {
    default: "Kornhwa · Lee manga, manhwa y cómic en español",
    template: "%s · Kornhwa",
  },
  description:
    "Descubre, lee y organiza tus mangas, manhwas, manhuas y cómics favoritos en español. Sincroniza tu progreso de lectura en cualquier dispositivo.",
  keywords: [
    "manga",
    "manhwa",
    "manhua",
    "cómic",
    "leer manhwa en español",
    "biblioteca",
    "Kornhwa",
  ],
  alternates: {
    canonical: "/",
  },
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    shortcut: "/icon.svg",
  },
  openGraph: {
    type: "website",
    locale: "es_ES",
    url: siteUrl,
    siteName: "Kornhwa",
    title: "Kornhwa · Lee manga, manhwa y cómic en español",
    description:
      "Descubre, lee y organiza tus mangas, manhwas, manhuas y cómics favoritos en español.",
    images: [
      {
        url: "/art/hero.webp",
        width: 1200,
        height: 675,
        alt: "Kornhwa · Plataforma de lectura de manga y manhwa en español",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Kornhwa · Lee manga, manhwa y cómic en español",
    description:
      "Descubre, lee y organiza tus mangas, manhwas, manhuas y cómics favoritos en español.",
    images: ["/art/hero.webp"],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es">
      <body>
        {children}
        <CookieBanner />
        <SileoToaster />
      </body>
    </html>
  );
}
