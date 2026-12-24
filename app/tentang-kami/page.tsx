import type { Metadata } from "next";
import Content from "./Content";

export const metadata: Metadata = {
  title: "Tentang Kami: BEM FT UNIMMA",
  description:
    "Visi, misi, dan struktur kepengurusan BEM Fakultas Teknik UNIMMA.",
  alternates: { canonical: "/tentang-kami" },
  openGraph: {
    title: "Tentang Kami: BEM FT UNIMMA",
    description:
      "Visi, misi, dan struktur kepengurusan BEM Fakultas Teknik UNIMMA.",
    url: "/tentang-kami",
    siteName: "BEM FT UNIMMA",
    locale: "id_ID",
    images: [
      {
        url: "/logo.png",
        width: 512,
        height: 512,
        alt: "Logo BEM FT UNIMMA",
      },
    ],
    type: "website",
  },
};

export default function TentangKami() {
  return <Content />;
}
