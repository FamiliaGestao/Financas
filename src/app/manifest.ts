import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "VITA Finance",
    short_name: "VITA Finance",
    description: "Controle, estabilidade e prosperidade para finanças pessoais e familiares.",
    start_url: "/",
    display: "standalone",
    background_color: "#F8FAF9",
    theme_color: "#0F6B56",
    lang: "pt-BR",
    icons: [
      {
        src: "/icons/icon-192.svg",
        sizes: "192x192",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.svg",
        sizes: "512x512",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}
