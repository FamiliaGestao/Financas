import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Stravix Finance",
    short_name: "Stravix Finance",
    description: "Controle, estabilidade e prosperidade para finanças pessoais e familiares.",
    start_url: "/",
    display: "standalone",
    background_color: "#F3F6FC",
    theme_color: "#0B1224",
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
