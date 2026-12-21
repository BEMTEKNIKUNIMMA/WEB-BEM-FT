import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BEM FT UNIMMA",
    short_name: "BEM FT",
    description:
      "Website resmi BEM Fakultas Teknik UNIMMA: informasi kegiatan, program kerja, dan aspirasi mahasiswa Fakultas Teknik.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#592eff",
    lang: "id",
    icons: [
      { src: "/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
