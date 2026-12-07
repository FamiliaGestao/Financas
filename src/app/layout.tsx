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
  title: "VITA Finance — Controle. Estabilidade. Prosperidade.",
  description:
    "Plataforma de inteligência financeira pessoal e familiar em Real brasileiro (BRL).",
  applicationName: "VITA Finance",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "VITA Finance",
    statusBarStyle: "default",
  },
  icons: {
    icon: "/icons/icon-192.svg",
    apple: "/icons/icon-192.svg",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#0F6B56" },
    { media: "(prefers-color-scheme: dark)", color: "#0B1110" },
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
