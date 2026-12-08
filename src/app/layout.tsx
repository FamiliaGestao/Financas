import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Stravix Finance — Controle. Estabilidade. Prosperidade.",
  description:
    "Plataforma de inteligência financeira pessoal e familiar em Real brasileiro (BRL).",
  applicationName: "Stravix Finance",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Stravix Finance",
    statusBarStyle: "default",
  },
  icons: {
    icon: "/icons/icon-192.svg?v=2",
    apple: "/icons/icon-192.svg?v=2",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#2F65F5" },
    { media: "(prefers-color-scheme: dark)", color: "#08132F" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className={`${plusJakarta.variable} ${inter.variable}`}>
      <body className="min-h-screen bg-[var(--vita-canvas)] text-[var(--vita-text-primary)]">
        {children}
      </body>
    </html>
  );
}
